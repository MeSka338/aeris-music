use super::{preview::preview_data, protocol::*, server::stop_claimed_host};
use crate::repository::{Repository, Result};
use crate::sync::model::Blob;
use crate::sync::{
    Journal, Peer, Session, Shared, changed, now, save_peer, secrets, storage, update,
};
use axum::{
    Json,
    extract::State as AxumState,
    http::{HeaderMap, StatusCode},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Clone)]
pub(super) struct Server {
    pub(super) app: Option<tauri::AppHandle>,
    pub(super) generation: String,
    pub(super) gate: std::sync::Arc<std::sync::Mutex<()>>,
    pub(super) dir: PathBuf,
    pub(super) service: Shared,
}
impl Server {
    fn update(&self, change: impl FnOnce(&mut Session)) {
        if let Some(app) = &self.app {
            update(app, &self.service, change)
        } else if let Ok(mut r) = self.service.inner.lock() {
            change(&mut r.view);
        }
    }
    fn changed(&self) {
        if let Some(app) = &self.app {
            changed(app)
        }
    }
}
pub(super) async fn rpc(
    AxumState(server): AxumState<Server>,
    headers: HeaderMap,
    Json(request): Json<Request>,
) -> std::result::Result<Json<Value>, (StatusCode, Json<Value>)> {
    let result = crate::blocking::run(move || process(&server, &headers, request)).await;
    result
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, Json(json!({"error":e}))))
}
fn authenticate(server: &Server, headers: &HeaderMap) -> Result<String> {
    let id = headers
        .get("x-aero-device")
        .and_then(|v| v.to_str().ok())
        .ok_or("Устройство не авторизовано")?;
    Uuid::parse_str(id).map_err(|_| "Некорректное устройство")?;
    let supplied = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or("Устройство не авторизовано")?;
    let expected = secrets::get(&format!("peer/{id}"))?
        .ok_or("Устройство забыто. Выполните сопряжение заново.")?;
    // Compare all token bytes without early exit.
    if supplied.len() != expected.len()
        || supplied
            .bytes()
            .zip(expected.bytes())
            .fold(0u8, |a, (b, c)| a | (b ^ c))
            != 0
    {
        return Err("Устройство не авторизовано".into());
    }
    let mut r = server
        .service
        .inner
        .lock()
        .map_err(|_| "Сеанс недоступен")?;
    let h = r.host.as_mut().ok_or("Компьютер не подготовлен")?;
    if h.owner.as_deref().is_some_and(|owner| owner != id) {
        return Err("Компьютер занят другим устройством".into());
    }
    h.owner = Some(id.into());
    h.active = true;
    Ok(id.into())
}
fn journal(r: &Repository, id: &str, peer: &str) -> Result<Journal> {
    let j = r
        .get::<Journal>("sync_journal")?
        .ok_or("Нет подготовленного сеанса")?;
    if j.id != id || j.peer.id != peer {
        return Err("Другой сеанс уже использует библиотеку".into());
    }
    Ok(j)
}
fn allowed(j: &Journal, b: &Blob) -> Result<()> {
    storage::validate_blob(b)?;
    if !j.result.blobs().contains(b) {
        return Err("Файл не входит в подтверждённый план".into());
    }
    Ok(())
}
fn process(server: &Server, headers: &HeaderMap, request: Request) -> Result<Value> {
    let _request = server.gate.lock().map_err(|_| "Сеанс недоступен")?;
    {
        let runtime = server
            .service
            .inner
            .lock()
            .map_err(|_| "Сеанс недоступен")?;
        let host = runtime.host.as_ref().ok_or("Компьютер не подготовлен")?;
        if host.generation != server.generation || runtime.running {
            return Err("Сеанс больше не активен или занят".into());
        }
    }
    process_claimed(server, headers, request)
}
fn process_claimed(server: &Server, headers: &HeaderMap, request: Request) -> Result<Value> {
    if let Request::Hello {
        version,
        device_id,
        name,
        secret: Some(secret),
    } = &request
    {
        if *version != 1 {
            return Err("Версии приложений несовместимы. Обновите оба приложения.".into());
        }
        Uuid::parse_str(device_id).map_err(|_| "Некорректный идентификатор")?;
        let (accepted, cert) = {
            let mut rt = server
                .service
                .inner
                .lock()
                .map_err(|_| "Сеанс недоступен")?;
            let h = rt.host.as_mut().ok_or("Компьютер не подготовлен")?;
            if h.owner.as_deref().is_some_and(|id| id != device_id) {
                return Err("Компьютер занят другим устройством".into());
            }
            if now() > h.pairing.expires_at
                || h.pairing.secret.is_empty()
                || &h.pairing.secret != secret
            {
                return Err(
                    "QR-код недействителен или просрочен. Создайте новый на компьютере.".into(),
                );
            }
            h.pairing.secret.clear();
            h.owner = Some(device_id.clone());
            h.active = true;
            (token(), h.pairing.certificate.clone())
        };
        secrets::set(&format!("peer/{device_id}"), &accepted)?;
        let r = Repository::open(&server.dir)?;
        let peer = Peer {
            id: device_id.clone(),
            name: name.chars().take(80).collect(),
            certificate: cert,
            hosts: vec![],
            port: 0,
        };
        save_peer(&r, &peer)?;
        drop(r);
        server.update(|v| {
            v.stage = "connected".into();
            v.peer_name = Some(name.clone());
            v.qr = None;
            v.qr_svg = None;
            v.message = Some("Проверьте изменения на iPhone".into());
        });
        return Ok(json!({"token":accepted}));
    }
    let peer = authenticate(server, headers)?;
    match request {
        Request::Hello { version, .. } => {
            if version != 1 {
                return Err("Версии приложений несовместимы".into());
            }
            Ok(json!({"version":1}))
        }
        Request::Snapshot => {
            let snapshot = storage::snapshot(&server.dir)?;
            server.update(|v| {
                v.stage = "connected".into();
                v.message = Some("Проверьте изменения на iPhone".into());
            });
            Ok(json!(snapshot))
        }
        Request::Preview { hash } => {
            let r = Repository::open(&server.dir)?;
            let snapshot = storage::snapshot_repo(&r)?;
            let blob = snapshot
                .tracks
                .iter()
                .filter_map(|t| t.cover.as_ref())
                .find(|b| b.hash == hash)
                .ok_or("Обложка не найдена")?;
            preview_data(&r, blob)
        }
        Request::Prepare {
            id,
            expected_revision,
            result,
            client,
        } => {
            Uuid::parse_str(&id).map_err(|_| "Некорректный сеанс")?;
            storage::validate_snapshot(&result)?;
            storage::validate_snapshot(&client)?;
            if client.device_id != peer {
                return Err("Снимок принадлежит другому устройству".into());
            }
            let mut r = Repository::open(&server.dir)?;
            if let Some(old) = r.get::<Journal>("sync_journal")? {
                if old.id == id && old.result == result && old.peer.id == peer {
                    return Ok(json!({"prepared":true}));
                }
                if old.phase != "review" {
                    return Err("Сначала продолжите незавершённый сеанс".into());
                }
            }
            r.ensure_writable()?;
            if r.data.revision != expected_revision {
                return Err("Библиотека компьютера изменилась. Выполните сравнение заново.".into());
            }
            let local = storage::snapshot_repo(&r)?;
            let all: Vec<_> = local.blobs().into_iter().chain(client.blobs()).collect();
            for b in result.blobs() {
                if !all.contains(&b) {
                    return Err("План содержит неизвестный файл".into());
                }
            }
            let peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
            let peer_info = peers
                .into_iter()
                .find(|p| p.id == peer)
                .ok_or("Устройство не связано")?;
            storage::check_space(&r, &storage::missing(&r, &result)?)?;
            let j = Journal {
                id: id.clone(),
                peer: peer_info,
                local,
                remote: client,
                decisions: Default::default(),
                result,
                phase: "prepared".into(),
            };
            r.transaction(|r| {
                r.ensure_writable()?;
                crate::sync::io::check_revision(
                    r,
                    expected_revision,
                    "Библиотека компьютера изменилась. Выполните сравнение заново.",
                )?;
                r.set("sync_lock", &id)?;
                r.set("sync_journal", &j)
            })?;
            drop(r);
            server.update(|v| {
                v.session_id = id;
                v.stage = "transferring".into();
                v.locked = true;
                v.message = Some("Передаём коллекцию".into());
            });
            Ok(json!({"prepared":true}))
        }
        Request::Status { id } => {
            let r = Repository::open(&server.dir)?;
            if let Some(j) = r.get::<Journal>("sync_journal")? {
                if j.id == id && j.peer.id == peer {
                    return Ok(
                        json!({"phase": if storage::is_applied(&r, &id)? { "applied" } else { &j.phase }}),
                    );
                }
            }
            if r.get::<bool>(&format!("confirmed/{id}/{peer}"))? == Some(true) {
                return Ok(json!({"phase":"confirmed"}));
            }
            Ok(json!({"phase":"missing"}))
        }
        Request::Progress {
            id,
            completed,
            total,
        } => {
            let r = Repository::open(&server.dir)?;
            let _ = journal(&r, &id, &peer)?;
            drop(r);
            server.update(|v| {
                v.completed = completed.min(total);
                v.total = total;
            });
            Ok(json!({"ok":true}))
        }
        Request::Read { id, blob, offset } => {
            let r = Repository::open(&server.dir)?;
            let j = journal(&r, &id, &peer)?;
            allowed(&j, &blob)?;
            Ok(json!({"bytes":STANDARD.encode(storage::read_block(&r,&blob,offset)?)}))
        }
        Request::Offset { id, blob } => {
            let r = Repository::open(&server.dir)?;
            let j = journal(&r, &id, &peer)?;
            allowed(&j, &blob)?;
            Ok(json!({"offset":storage::offset(&r,&id,&blob)?}))
        }
        Request::Write {
            id,
            blob,
            offset,
            bytes,
        } => {
            let r = Repository::open(&server.dir)?;
            let j = journal(&r, &id, &peer)?;
            if j.phase != "prepared" {
                return Err("Изменения уже применяются".into());
            }
            allowed(&j, &blob)?;
            let bytes = STANDARD.decode(bytes).map_err(|_| "Некорректный блок")?;
            Ok(json!({"offset":storage::write_block(&r,&id,&blob,offset,&bytes)?}))
        }
        Request::Apply { id } => {
            let mut r = Repository::open(&server.dir)?;
            let j = journal(&r, &id, &peer)?;
            storage::apply(&mut r, &id, &j.result, &peer)?;
            drop(r);
            server.changed();
            server.update(|v| {
                v.stage = "confirming".into();
                v.message = Some("Ожидаем подтверждения iPhone".into());
            });
            Ok(json!({"applied":true}))
        }
        Request::Confirm { id } => {
            let mut r = Repository::open(&server.dir)?;
            if let Some(j) = r.get::<Journal>("sync_journal")? {
                if j.id != id || j.peer.id != peer || !storage::is_applied(&r, &id)? {
                    return Err("Изменения ещё не применены".into());
                }
                storage::confirm(&mut r, &id, &peer)?;
            } else if r.get::<bool>(&format!("confirmed/{id}/{peer}"))? != Some(true) {
                return Err("Нет подтверждённого сеанса".into());
            }
            drop(r);
            server.update(|v| {
                v.stage = "completed".into();
                v.locked = false;
                v.message = Some("Коллекции синхронизированы".into());
            });
            stop_claimed_host(&server.service, &server.generation);
            Ok(json!({"confirmed":true}))
        }
        Request::Cancel { id } => {
            let mut r = Repository::open(&server.dir)?;
            storage::cancel(&mut r, &id, &peer)?;
            drop(r);
            server.update(|v| {
                v.stage = "cancelled".into();
                v.locked = false;
                v.message = Some("Синхронизация отменена".into());
            });
            stop_claimed_host(&server.service, &server.generation);
            Ok(json!({"cancelled":true}))
        }
    }
}
