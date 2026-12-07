use super::{
    client::{Link, call},
    protocol::Request,
    server::stop_host,
};
use crate::repository::{Repository, Result};
use crate::sync::model::{Blob, Snapshot};
use crate::sync::{Journal, Shared, changed, merge, storage, update};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

pub async fn transfer(app: tauri::AppHandle, dir: PathBuf, s: Shared) -> Result<()> {
    let (link, cancel) = {
        let rt = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        (rt.link.clone().ok_or("Нет соединения")?, rt.cancel.clone())
    };
    let mut journal = {
        let r = Repository::open(&dir)?;
        r.get::<Journal>("sync_journal")?
            .ok_or("Нет плана передачи")?
    };
    prepare_local(&dir, &mut journal)?;
    let mut transfer = Transfer {
        app,
        dir,
        service: s,
        link,
        cancel,
        journal,
    };
    transfer.run().await
}

fn prepare_local(dir: &Path, j: &mut Journal) -> Result<()> {
    if j.phase == "review" {
        let base = {
            let r = Repository::open(&dir)?;
            r.get::<Snapshot>(&format!("baseline/{}", j.peer.id))?
        };
        let plan = merge::plan(&j.local, &j.remote, base.as_ref(), &j.decisions)?;
        if !plan.conflicts.is_empty() {
            return Err("Разрешите все конфликты".into());
        }
        {
            let mut r = Repository::open(&dir)?;
            r.ensure_writable()?;
            if r.data.revision != j.local.revision {
                return Err("Коллекция iPhone изменилась. Выполните сравнение заново.".into());
            }
            storage::check_space(&r, &storage::missing(&r, &j.result)?)?;
            r.transaction(|r| {
                r.set("sync_lock", &j.id)?;
                j.phase = "preparing".into();
                r.set("sync_journal", &j)
            })?;
        }
    }
    Ok(())
}

struct Transfer {
    app: tauri::AppHandle,
    dir: PathBuf,
    service: Shared,
    link: Link,
    cancel: Arc<AtomicBool>,
    journal: Journal,
}

impl Transfer {
    async fn run(&mut self) -> Result<()> {
        if cancelled(&self.cancel) {
            return Err("Передача приостановлена".into());
        }
        update(&self.app, &self.service, |v| {
            v.stage = "preparing".into();
            v.plan = None;
            v.locked = true;
            v.message = Some("Проверяем место и готовность устройств".into());
        });
        let status = self.prepare_remote().await?;
        if status["phase"] != "applied" && status["phase"] != "confirmed" {
            self.copy_assets().await?;
            if cancelled(&self.cancel) {
                return Err("Передача приостановлена".into());
            }
            update(&self.app, &self.service, |v| {
                v.stage = "applying".into();
                v.message = Some("Применяем проверенные изменения".into());
            });
            let _: Value = call(
                &self.link,
                &Request::Apply {
                    id: self.journal.id.clone(),
                },
            )
            .await?;
        }
        self.confirm(status["phase"] == "confirmed").await
    }

    async fn prepare_remote(&self) -> Result<Value> {
        let status: Value = call(
            &self.link,
            &Request::Status {
                id: self.journal.id.clone(),
            },
        )
        .await?;
        if status["phase"] == "missing" {
            let _: Value = call(
                &self.link,
                &Request::Prepare {
                    id: self.journal.id.clone(),
                    expected_revision: self.journal.remote.revision,
                    result: self.journal.result.clone(),
                    client: self.journal.local.clone(),
                },
            )
            .await?;
        }
        Ok(status)
    }

    async fn copy_assets(&mut self) -> Result<()> {
        self.journal.phase = "prepared".into();
        {
            let r = Repository::open(&self.dir)?;
            r.set("sync_journal", &self.journal)?;
        }
        let local_missing = {
            let r = Repository::open(&self.dir)?;
            storage::missing(&r, &self.journal.result)?
        };
        let mut remote_missing = Vec::new();
        for blob in self.journal.result.blobs() {
            let v: Value = call(
                &self.link,
                &Request::Offset {
                    id: self.journal.id.clone(),
                    blob: blob.clone(),
                },
            )
            .await?;
            if v["offset"].as_u64().unwrap_or(0) < blob.size {
                remote_missing.push(blob)
            }
        }
        let total = local_missing
            .iter()
            .chain(remote_missing.iter())
            .map(|b| b.size)
            .sum();
        let mut completed = 0;
        update(&self.app, &self.service, |v| {
            v.stage = "transferring".into();
            v.total = total;
            v.completed = 0;
            v.message = None;
        });
        for blob in local_missing {
            self.receive(&blob, &mut completed, total).await?;
        }
        for blob in remote_missing {
            self.send(&blob, &mut completed, total).await?;
        }
        Ok(())
    }

    async fn receive(&self, blob: &Blob, completed: &mut u64, total: u64) -> Result<()> {
        let mut offset = {
            let r = Repository::open(&self.dir)?;
            storage::offset(&r, &self.journal.id, blob)?
        };
        *completed += offset;
        while offset < blob.size {
            if cancelled(&self.cancel) {
                return Err(
                    "Передача приостановлена. Продолжите, когда оба приложения будут открыты."
                        .into(),
                );
            }
            let v: Value = call(
                &self.link,
                &Request::Read {
                    id: self.journal.id.clone(),
                    blob: blob.clone(),
                    offset,
                },
            )
            .await?;
            let bytes = STANDARD
                .decode(v["bytes"].as_str().ok_or("Некорректный блок")?)
                .map_err(|_| "Повреждён блок")?;
            let next = {
                let r = Repository::open(&self.dir)?;
                storage::write_block(&r, &self.journal.id, blob, offset, &bytes)?
            };
            *completed += next - offset;
            offset = next;
            self.report(*completed, total).await?;
        }
        Ok(())
    }

    async fn send(&self, blob: &Blob, completed: &mut u64, total: u64) -> Result<()> {
        let v: Value = call(
            &self.link,
            &Request::Offset {
                id: self.journal.id.clone(),
                blob: blob.clone(),
            },
        )
        .await?;
        let mut offset = v["offset"].as_u64().ok_or("Некорректное смещение")?;
        *completed += offset;
        while offset < blob.size {
            if cancelled(&self.cancel) {
                return Err("Передача приостановлена. Продолжите вручную.".into());
            }
            let bytes = {
                let r = Repository::open(&self.dir)?;
                storage::read_block(&r, blob, offset)?
            };
            let v: Value = call(
                &self.link,
                &Request::Write {
                    id: self.journal.id.clone(),
                    blob: blob.clone(),
                    offset,
                    bytes: STANDARD.encode(bytes),
                },
            )
            .await?;
            let next = v["offset"].as_u64().ok_or("Некорректный ответ")?;
            if next <= offset || next > blob.size {
                return Err("Неверное подтверждение блока".into());
            }
            *completed += next - offset;
            offset = next;
            self.report(*completed, total).await?;
        }
        Ok(())
    }

    async fn report(&self, completed: u64, total: u64) -> Result<()> {
        update(&self.app, &self.service, |v| v.completed = completed);
        let _: Value = call(
            &self.link,
            &Request::Progress {
                id: self.journal.id.clone(),
                completed,
                total,
            },
        )
        .await?;
        Ok(())
    }

    async fn confirm(&self, remote_confirmed: bool) -> Result<()> {
        // Once either side commits, cancellation is unsafe; complete idempotently.
        update(&self.app, &self.service, |v| {
            v.stage = "confirming".into();
            v.message = Some("Подтверждаем результат на обоих устройствах".into());
        });
        {
            let mut r = Repository::open(&self.dir)?;
            storage::apply(
                &mut r,
                &self.journal.id,
                &self.journal.result,
                &self.journal.peer.id,
            )?;
        }
        changed(&self.app);
        if !remote_confirmed {
            let _: Value = call(
                &self.link,
                &Request::Confirm {
                    id: self.journal.id.clone(),
                },
            )
            .await?;
        }
        {
            let mut r = Repository::open(&self.dir)?;
            storage::confirm(&mut r, &self.journal.id, &self.journal.peer.id)?;
        }
        update(&self.app, &self.service, |v| {
            v.stage = "completed".into();
            v.completed = v.total;
            v.locked = false;
            v.message = Some("Коллекции синхронизированы".into());
        });
        if let Ok(mut rt) = self.service.inner.lock() {
            rt.link = None;
        }
        Ok(())
    }
}
fn cancelled(flag: &Arc<AtomicBool>) -> bool {
    flag.load(Ordering::SeqCst)
}
pub async fn cancel(app: tauri::AppHandle, dir: PathBuf, s: Shared) -> Result<()> {
    let (running, link) = {
        let rt = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if matches!(rt.view.stage.as_str(), "applying" | "confirming") {
            return Err("Дождитесь подтверждения результата".into());
        }
        rt.cancel.store(true, Ordering::SeqCst);
        (rt.running, rt.link.clone())
    };
    if running {
        return Ok(());
    }
    let j = {
        let r = Repository::open(&dir)?;
        r.get::<Journal>("sync_journal")?
    };
    if link.is_none()
        && s.inner
            .lock()
            .map_err(|_| "Сеанс недоступен")?
            .host
            .is_some()
        && j.is_some()
    {
        stop_host(&s);
        update(&app, &s, |v| {
            v.stage = "interrupted".into();
            v.message = Some(
                "Соединение остановлено. Подготовьте компьютер заново и продолжите на iPhone."
                    .into(),
            );
        });
        return Ok(());
    }
    if let Some(j) = j {
        if j.phase == "applied" || {
            let r = Repository::open(&dir)?;
            storage::is_applied(&r, &j.id)?
        } {
            return Err("Изменения уже применены. Продолжите подтверждение.".into());
        }
        if j.phase != "review" {
            let link=link.ok_or("Для отмены подготовленного сеанса подключитесь к компьютеру. Это освободит обе библиотеки." )?;
            let status: Value = call(&link, &Request::Status { id: j.id.clone() }).await?;
            if status["phase"] == "applied" || status["phase"] == "confirmed" {
                return Err("Компьютер уже применил изменения. Продолжите подтверждение.".into());
            }
            if status["phase"] != "missing" {
                let _: Value = call(&link, &Request::Cancel { id: j.id.clone() }).await?;
            }
        }
        let r = Repository::open(&dir)?;
        r.remove("sync_journal")?;
        if r.get::<String>("sync_lock")?.as_deref() == Some(&j.id) {
            r.remove("sync_lock")?;
        }
    }
    stop_host(&s);
    {
        let mut rt = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        rt.link = None;
    }
    update(&app, &s, |v| {
        v.stage = "cancelled".into();
        v.locked = false;
        v.qr = None;
        v.qr_svg = None;
        v.message = Some("Сеанс завершён. Библиотека сохранена.".into());
    });
    Ok(())
}
