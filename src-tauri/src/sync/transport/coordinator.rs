use super::{
    client::{Link, call},
    protocol::Request,
    server::stop_host,
};
use crate::repository::{Repository, Result};
use crate::sync::model::{Blob, Snapshot};
use crate::sync::{
    Journal, Shared, changed, io::with_repository, merge, session::Operation, storage, update,
};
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
    let prepare_dir = dir.clone();
    let journal = crate::blocking::run(move || {
        let mut journal = {
            let repository = Repository::open(&prepare_dir)?;
            repository
                .get::<Journal>("sync_journal")?
                .ok_or("Нет плана передачи")?
        };
        prepare_local(&prepare_dir, &mut journal)?;
        Ok(journal)
    })
    .await?;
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
            let r = Repository::open(dir)?;
            r.get::<Snapshot>(&format!("baseline/{}", j.peer.id))?
        };
        let plan = merge::plan(&j.local, &j.remote, base.as_ref(), &j.decisions)?;
        if !plan.conflicts.is_empty() {
            return Err("Разрешите все конфликты".into());
        }
        {
            let mut r = Repository::open(dir)?;
            r.ensure_writable()?;
            if r.data.revision != j.local.revision {
                return Err("Коллекция iPhone изменилась. Выполните сравнение заново.".into());
            }
            storage::check_space(&r, &storage::missing(&r, &j.result)?)?;
            r.transaction(|r| {
                r.ensure_writable()?;
                crate::sync::io::check_revision(
                    r,
                    j.local.revision,
                    "Коллекция iPhone изменилась. Выполните сравнение заново.",
                )?;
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
        let journal = self.journal.clone();
        let local_missing = with_repository(&self.dir, move |r| {
            r.set("sync_journal", &journal)?;
            storage::missing(r, &journal.result)
        })
        .await?;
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
        let local_blob = blob.clone();
        let session = self.journal.id.clone();
        let mut offset = with_repository(&self.dir, move |r| {
            storage::offset(r, &session, &local_blob)
        })
        .await?;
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
            let local_blob = blob.clone();
            let session = self.journal.id.clone();
            let next = with_repository(&self.dir, move |r| {
                let bytes = STANDARD
                    .decode(v["bytes"].as_str().ok_or("Некорректный блок")?)
                    .map_err(|_| "Повреждён блок")?;
                storage::write_block(r, &session, &local_blob, offset, &bytes)
            })
            .await?;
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
            let local_blob = blob.clone();
            let bytes = with_repository(&self.dir, move |r| {
                Ok(STANDARD.encode(storage::read_block(r, &local_blob, offset)?))
            })
            .await?;
            let v: Value = call(
                &self.link,
                &Request::Write {
                    id: self.journal.id.clone(),
                    blob: blob.clone(),
                    offset,
                    bytes,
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
        let result = self.journal.result.clone();
        let session = self.journal.id.clone();
        let peer = self.journal.peer.id.clone();
        with_repository(&self.dir, move |r| {
            storage::apply(r, &session, &result, &peer)
        })
        .await?;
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
        let session = self.journal.id.clone();
        let peer = self.journal.peer.id.clone();
        with_repository(&self.dir, move |r| storage::confirm(r, &session, &peer)).await?;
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
    let Some(_operation) = Operation::cancellation(&s)? else {
        return Ok(());
    };
    let hosting = s
        .inner
        .lock()
        .map_err(|_| "Сеанс недоступен")?
        .host
        .is_some();
    if hosting {
        let stopping = s.clone();
        crate::blocking::run(move || {
            stop_host(&stopping);
            Ok(())
        })
        .await?;
        let (pending, locked) = with_repository(&dir, |r| {
            Ok((
                r.get::<Journal>("sync_journal")?,
                r.get::<String>("sync_lock")?.is_some(),
            ))
        })
        .await?;
        {
            s.inner.lock().map_err(|_| "Сеанс недоступен")?.link = None;
        }
        update(&app, &s, |view| {
            view.stage = if pending.is_some() || locked {
                "interrupted"
            } else {
                "cancelled"
            }
            .into();
            view.locked = locked
                || pending
                    .as_ref()
                    .is_some_and(|journal| journal.phase != "review");
            if let Some(journal) = pending {
                view.session_id = journal.id;
                view.peer_name = Some(journal.peer.name);
            }
            view.qr = None;
            view.qr_svg = None;
            view.message = Some(
                "Соединение остановлено. Подготовьте компьютер заново и продолжите на iPhone."
                    .into(),
            );
        });
        return Ok(());
    }
    let link = s.inner.lock().map_err(|_| "Сеанс недоступен")?.link.clone();
    let j = with_repository(&dir, |r| r.get::<Journal>("sync_journal")).await?;
    if let Some(j) = j {
        let session = j.id.clone();
        if j.phase == "applied"
            || with_repository(&dir, move |r| storage::is_applied(r, &session)).await?
        {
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
        with_repository(&dir, move |r| storage::cancel(r, &j.id, &j.peer.id)).await?;
    } else {
        with_repository(&dir, |r| {
            if r.get::<String>("sync_lock")?.is_some() {
                return Err(
                    "Сохранена блокировка без журнала. Необходимо восстановление сеанса.".into(),
                );
            }
            Ok(())
        })
        .await?;
    }
    let stopping = s.clone();
    crate::blocking::run(move || {
        stop_host(&stopping);
        Ok(())
    })
    .await?;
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
