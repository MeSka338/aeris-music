mod discovery;
mod merge;
pub mod model;
mod secrets;
mod storage;
mod transport;
use crate::repository::{Repository, Result};
use model::*;
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};
use tauri::{Emitter, Manager, State};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Peer {
    pub id: String,
    pub name: String,
    pub certificate: String,
    pub hosts: Vec<String>,
    pub port: u16,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub session_id: String,
    pub sequence: u64,
    pub stage: String,
    pub role: String,
    pub peer_name: Option<String>,
    pub qr: Option<String>,
    pub qr_svg: Option<String>,
    pub expires_at: Option<u64>,
    pub plan: Option<Plan>,
    pub completed: u64,
    pub total: u64,
    pub message: Option<String>,
    pub locked: bool,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Journal {
    pub id: String,
    pub peer: Peer,
    pub local: Snapshot,
    pub remote: Snapshot,
    pub decisions: Decisions,
    pub result: Snapshot,
    pub phase: String,
}
#[derive(Default)]
pub struct Runtime {
    pub view: Session,
    pub host: Option<transport::Host>,
    pub link: Option<transport::Link>,
    pub running: bool,
    pub cancel: Arc<AtomicBool>,
}
#[derive(Default)]
pub struct Service {
    pub inner: Mutex<Runtime>,
    pub sequence: AtomicU64,
}
pub type Shared = Arc<Service>;
pub struct SyncService(pub Shared);
impl Default for SyncService {
    fn default() -> Self {
        Self(Arc::new(Service::default()))
    }
}
pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn root(app: &tauri::AppHandle) -> Result<PathBuf> {
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}
pub fn update(app: &tauri::AppHandle, s: &Shared, change: impl FnOnce(&mut Session)) {
    let view = {
        let Ok(mut runtime) = s.inner.lock() else {
            return;
        };
        change(&mut runtime.view);
        runtime.view.sequence = s.sequence.fetch_add(1, Ordering::SeqCst) + 1;
        runtime.view.clone()
    };
    let _ = app.emit("sync-state", &view);
}
pub fn changed(app: &tauri::AppHandle) {
    let _ = app.emit("library-changed", ());
}
pub fn idle(s: &Shared) -> Result<()> {
    let r = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if r.running || r.host.is_some() {
        Err("Сначала завершите текущий сеанс".into())
    } else {
        Ok(())
    }
}
#[tauri::command(async)]
pub fn sync_get_state(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<Session> {
    let mut runtime = service.0.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if runtime.view.stage.is_empty() {
        let r = Repository::open(&root(&app)?)?;
        if let Some(j) = r.get::<Journal>("sync_journal")? {
            runtime.view=Session{session_id:j.id,stage:"interrupted".into(),role:if cfg!(target_os="ios"){"client"}else{"host"}.into(),peer_name:Some(j.peer.name),message:Some("Сохранён незавершённый сеанс. Подготовьте компьютер и нажмите «Продолжить» на iPhone.".into()),locked:r.get::<String>("sync_lock")?.is_some(),..Default::default()};
        } else {
            runtime.view.stage = "idle".into();
            runtime.view.role = if cfg!(target_os = "ios") {
                "client"
            } else {
                "host"
            }
            .into();
        }
    }
    Ok(runtime.view.clone())
}
#[tauri::command(async)]
pub fn sync_get_peers(app: tauri::AppHandle) -> Result<Vec<Peer>> {
    let r = Repository::open(&root(&app)?)?;
    Ok(r.get("sync_peers")?.unwrap_or_default())
}
pub fn save_peer(r: &Repository, peer: &Peer) -> Result<()> {
    let mut peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
    peers.retain(|p| p.id != peer.id);
    peers.push(peer.clone());
    r.set("sync_peers", &peers)
}
#[tauri::command(async)]
pub async fn sync_prepare(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
) -> Result<Session> {
    if cfg!(target_os = "ios") {
        return Err("Подготовьте соединение на компьютере".into());
    }
    idle(&service.0)?;
    {
        let mut r = service.0.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if r.running || r.host.is_some() {
            return Err("Сеанс уже открыт".into());
        }
        r.running = true;
    }
    let result = transport::host(app.clone(), root(&app)?, service.0.clone()).await;
    if let Ok(mut r) = service.0.inner.lock() {
        r.running = false;
    }
    result?;
    Ok(service
        .0
        .inner
        .lock()
        .map_err(|_| "Сеанс недоступен")?
        .view
        .clone())
}
#[tauri::command(async)]
pub async fn sync_connect(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    qr: Option<String>,
    peer_id: Option<String>,
) -> Result<Session> {
    idle(&service.0)?;
    let s = service.0.clone();
    update(&app, &s, |v| {
        *v = Session {
            session_id: Uuid::new_v4().to_string(),
            stage: "connecting".into(),
            role: "client".into(),
            ..Default::default()
        };
    });
    {
        let mut r = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if r.running || r.host.is_some() {
            return Err("Сеанс уже открыт".into());
        }
        r.running = true;
    }
    let result = transport::connect(app.clone(), root(&app)?, s.clone(), qr, peer_id).await;
    if let Ok(mut r) = s.inner.lock() {
        r.running = false;
    }
    if let Err(e) = &result {
        let pending = Repository::open(&root(&app)?)
            .and_then(|r| r.get::<Journal>("sync_journal"))
            .ok()
            .flatten();
        update(&app, &s, |v| {
            v.stage = if pending.as_ref().is_some_and(|j| j.phase != "review") {
                "interrupted"
            } else {
                "error"
            }
            .into();
            if let Some(j) = pending {
                v.session_id = j.id;
                v.peer_name = Some(j.peer.name);
                v.locked = j.phase != "review";
            }
            v.message = Some(e.clone());
        });
    }
    result?;
    Ok(s.inner.lock().map_err(|_| "Сеанс недоступен")?.view.clone())
}
#[tauri::command(async)]
pub fn sync_decide(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    decisions: Decisions,
) -> Result<Plan> {
    let s = service.0.clone();
    if s.inner.lock().map_err(|_| "Сеанс недоступен")?.running {
        return Err("Передача уже началась".into());
    }
    let dir = root(&app)?;
    let r = Repository::open(&dir)?;
    let mut j = r
        .get::<Journal>("sync_journal")?
        .ok_or("Сначала подключитесь к компьютеру")?;
    if j.phase != "review" {
        return Err("Решения уже применяются. Продолжите сохранённый сеанс.".into());
    }
    let base = r.get::<Snapshot>(&format!("baseline/{}", j.peer.id))?;
    let plan = merge::plan(&j.local, &j.remote, base.as_ref(), &decisions)?;
    j.decisions = decisions;
    j.result = plan.result.clone();
    r.set("sync_journal", &j)?;
    drop(r);
    update(&app, &s, |v| {
        v.plan = Some(plan.clone());
        v.stage = "review".into();
        v.message = None;
    });
    Ok(plan)
}
#[tauri::command(async)]
pub async fn sync_start(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<()> {
    let s = service.0.clone();
    {
        let mut runtime = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if runtime.running {
            return Err("Передача уже идёт".into());
        }
        if runtime.link.is_none() {
            return Err("Сначала подключитесь к компьютеру".into());
        }
        if runtime
            .view
            .plan
            .as_ref()
            .is_some_and(|p| !p.conflicts.is_empty())
        {
            return Err("Разрешите все конфликты".into());
        }
        runtime.running = true;
        runtime.cancel.store(false, Ordering::SeqCst);
    }
    let dir = root(&app)?;
    let cloned = s.clone();
    tauri::async_runtime::spawn(async move {
        let result = transport::transfer(app.clone(), dir.clone(), cloned.clone()).await;
        if let Ok(mut r) = cloned.inner.lock() {
            r.running = false;
        }
        if let Err(e) = result {
            let locked = Repository::open(&dir)
                .and_then(|r| r.get::<String>("sync_lock"))
                .ok()
                .flatten()
                .is_some();
            update(&app, &cloned, |v| {
                v.stage = "interrupted".into();
                v.message = Some(e);
                v.locked = locked;
            });
        }
    });
    Ok(())
}
#[tauri::command(async)]
pub async fn sync_cancel(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<()> {
    transport::cancel(app.clone(), root(&app)?, service.0.clone()).await
}
#[tauri::command(async)]
pub async fn sync_resume(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<()> {
    let peer = {
        let r = Repository::open(&root(&app)?)?;
        r.get::<Journal>("sync_journal")?
            .ok_or("Нет сохранённого сеанса")?
            .peer
            .id
    };
    transport::connect(
        app.clone(),
        root(&app)?,
        service.0.clone(),
        None,
        Some(peer),
    )
    .await?;
    sync_start(app, service).await
}
#[tauri::command(async)]
pub async fn sync_forget(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    peer_id: String,
) -> Result<()> {
    idle(&service.0)?;
    let r = Repository::open(&root(&app)?)?;
    if r.get::<Journal>("sync_journal")?
        .is_some_and(|j| j.peer.id == peer_id)
    {
        return Err("Сначала завершите или отмените незавершённый сеанс".into());
    }
    let mut peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
    peers.retain(|p| p.id != peer_id);
    r.set("sync_peers", &peers)?;
    r.remove(&format!("baseline/{peer_id}"))?;
    secrets::remove(&format!("peer/{peer_id}"))?;
    Ok(())
}

#[tauri::command(async)]
pub fn sync_get_comparison(app: tauri::AppHandle) -> Result<serde_json::Value> {
    let r = Repository::open(&root(&app)?)?;
    let j = r.get::<Journal>("sync_journal")?.ok_or("Нет сравнения")?;
    Ok(
        serde_json::json!({"peerId":j.peer.id,"decisions":j.decisions,"local":j.local,"remote":j.remote}),
    )
}
#[tauri::command(async)]
pub fn sync_pause(service: State<'_, SyncService>) -> Result<()> {
    let r = service.0.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if r.running && !matches!(r.view.stage.as_str(), "applying" | "confirming") {
        r.cancel.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command(async)]
pub async fn sync_preview_cover(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    side: String,
    hash: String,
) -> Result<String> {
    transport::preview(app, service.0.clone(), side, hash).await
}

#[cfg(mobile)]
pub fn suspend(app: &tauri::AppHandle) {
    let s = app.state::<SyncService>();
    if let Ok(r) = s.0.inner.lock() {
        if r.running && !matches!(r.view.stage.as_str(), "applying" | "confirming") {
            r.cancel.store(true, Ordering::SeqCst);
        }
    }
}
