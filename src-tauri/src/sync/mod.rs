mod discovery;
mod io;
mod merge;
pub mod model;
mod secrets;
mod session;
mod storage;
mod transport;
use crate::repository::{Repository, Result};
use io::with_repository;
use model::*;
use serde::{Deserialize, Serialize};
use session::{Kind, Operation};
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
#[tauri::command]
pub async fn sync_get_state(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
) -> Result<Session> {
    {
        let runtime = service.0.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if !runtime.view.stage.is_empty() {
            return Ok(runtime.view.clone());
        }
    }
    let dir = root(&app)?;
    let restored = crate::blocking::run(move || session::restore(&dir)).await?;
    let mut runtime = service.0.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if runtime.view.stage.is_empty() {
        runtime.view = restored;
        runtime.view.sequence = service.0.sequence.fetch_add(1, Ordering::SeqCst) + 1;
    }
    Ok(runtime.view.clone())
}
#[tauri::command]
pub async fn sync_get_peers(app: tauri::AppHandle) -> Result<Vec<Peer>> {
    with_repository(&root(&app)?, |r| {
        Ok(r.get("sync_peers")?.unwrap_or_default())
    })
    .await
}
pub fn save_peer(r: &Repository, peer: &Peer) -> Result<()> {
    let mut peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
    peers.retain(|p| p.id != peer.id);
    peers.push(peer.clone());
    r.set("sync_peers", &peers)
}
#[tauri::command]
pub async fn sync_prepare(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
) -> Result<Session> {
    if cfg!(target_os = "ios") {
        return Err("Подготовьте соединение на компьютере".into());
    }
    let dir = root(&app)?;
    let _operation = Operation::acquire(&service.0, Kind::Connection)?;
    transport::host(app, dir, service.0.clone()).await?;
    Ok(service
        .0
        .inner
        .lock()
        .map_err(|_| "Сеанс недоступен")?
        .view
        .clone())
}
#[tauri::command]
pub async fn sync_connect(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    qr: Option<String>,
    peer_id: Option<String>,
) -> Result<Session> {
    let dir = root(&app)?;
    let _operation = Operation::acquire(&service.0, Kind::Connection)?;
    connect_session(app, dir, service.0.clone(), qr, peer_id).await
}
async fn connect_session(
    app: tauri::AppHandle,
    dir: PathBuf,
    s: Shared,
    qr: Option<String>,
    peer_id: Option<String>,
) -> Result<Session> {
    let recovering = dir.clone();
    let restored = crate::blocking::run(move || session::restore(&recovering)).await?;
    update(&app, &s, |v| {
        *v = Session {
            session_id: Uuid::new_v4().to_string(),
            stage: "connecting".into(),
            role: "client".into(),
            locked: restored.locked,
            ..Default::default()
        };
    });
    let result = transport::connect(app.clone(), dir.clone(), s.clone(), qr, peer_id).await;
    if let Err(error) = &result {
        let pending = with_repository(&dir, |r| {
            Ok((
                r.get::<Journal>("sync_journal")?,
                r.get::<String>("sync_lock")?.is_some(),
            ))
        })
        .await;
        update(&app, &s, |v| {
            match pending {
                Ok((journal, locked)) => {
                    v.stage = if locked || journal.as_ref().is_some_and(|j| j.phase != "review") {
                        "interrupted"
                    } else {
                        "error"
                    }
                    .into();
                    v.locked = locked || journal.as_ref().is_some_and(|j| j.phase != "review");
                    if let Some(j) = journal {
                        v.session_id = j.id;
                        v.peer_name = Some(j.peer.name);
                    }
                }
                Err(_) => {
                    v.stage = "interrupted".into();
                    v.locked = true;
                }
            }
            v.message = Some(error.clone());
        });
    }
    result?;
    Ok(s.inner.lock().map_err(|_| "Сеанс недоступен")?.view.clone())
}

#[tauri::command]
pub async fn sync_decide(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    decisions: Decisions,
) -> Result<Plan> {
    let dir = root(&app)?;
    let _operation = Operation::acquire(&service.0, Kind::Review)?;
    let plan = with_repository(&dir, move |r| {
        let mut journal = r
            .get::<Journal>("sync_journal")?
            .ok_or("Сначала подключитесь к компьютеру")?;
        if journal.phase != "review" {
            return Err("Решения уже применяются. Продолжите сохранённый сеанс.".into());
        }
        if journal.local.revision != r.data.revision {
            return Err("Библиотека изменилась. Выполните сравнение заново.".into());
        }
        let base = r.get::<Snapshot>(&format!("baseline/{}", journal.peer.id))?;
        let plan = merge::plan(&journal.local, &journal.remote, base.as_ref(), &decisions)?;
        journal.decisions = decisions;
        journal.result = plan.result.clone();
        r.set("sync_journal", &journal)?;
        Ok(plan)
    })
    .await?;
    update(&app, &service.0, |v| {
        v.plan = Some(plan.clone());
        v.stage = "review".into();
        v.message = None;
    });
    Ok(plan)
}
#[tauri::command]
pub async fn sync_start(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<()> {
    let dir = root(&app)?;
    let operation = Operation::acquire(&service.0, Kind::Transfer)?;
    launch_transfer(app, dir, service.0.clone(), operation)
}
fn launch_transfer(
    app: tauri::AppHandle,
    dir: PathBuf,
    service: Shared,
    operation: Operation,
) -> Result<()> {
    operation.begin_transfer()?;
    tauri::async_runtime::spawn(async move {
        let _operation = operation;
        let result = transport::transfer(app.clone(), dir.clone(), service.clone()).await;
        if let Err(error) = result {
            let locked = with_repository(&dir, |r| Ok(r.get::<String>("sync_lock")?.is_some()))
                .await
                .unwrap_or(true);
            update(&app, &service, |v| {
                v.stage = "interrupted".into();
                v.message = Some(error);
                v.locked = locked;
            });
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn sync_cancel(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<()> {
    transport::cancel(app.clone(), root(&app)?, service.0.clone()).await
}
#[tauri::command]
pub async fn sync_resume(app: tauri::AppHandle, service: State<'_, SyncService>) -> Result<()> {
    let dir = root(&app)?;
    let operation = Operation::acquire(&service.0, Kind::Connection)?;
    let peer = with_repository(&dir, |r| {
        Ok(r.get::<Journal>("sync_journal")?
            .ok_or("Нет сохранённого сеанса")?
            .peer
            .id)
    })
    .await?;
    connect_session(
        app.clone(),
        dir.clone(),
        service.0.clone(),
        None,
        Some(peer),
    )
    .await?;
    launch_transfer(app, dir, service.0.clone(), operation)
}
#[tauri::command]
pub async fn sync_forget(
    app: tauri::AppHandle,
    service: State<'_, SyncService>,
    peer_id: String,
) -> Result<()> {
    let dir = root(&app)?;
    let _operation = Operation::acquire(&service.0, Kind::Connection)?;
    with_repository(&dir, move |r| {
        if r.get::<Journal>("sync_journal")?
            .is_some_and(|j| j.peer.id == peer_id)
        {
            return Err("Сначала завершите или отмените незавершённый сеанс".into());
        }
        let mut peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
        peers.retain(|p| p.id != peer_id);
        r.transaction(|r| {
            r.set("sync_peers", &peers)?;
            r.remove(&format!("baseline/{peer_id}"))
        })?;
        secrets::remove(&format!("peer/{peer_id}"))?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn sync_get_comparison(app: tauri::AppHandle) -> Result<serde_json::Value> {
    with_repository(&root(&app)?, |r| {
        let j = r.get::<Journal>("sync_journal")?.ok_or("Нет сравнения")?;
        Ok(serde_json::json!({"peerId":j.peer.id,"decisions":j.decisions,"local":j.local,"remote":j.remote}))
    }).await
}
#[tauri::command]
pub fn sync_pause(service: State<'_, SyncService>) -> Result<()> {
    let r = service.0.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if r.running && !matches!(r.view.stage.as_str(), "applying" | "confirming") {
        r.cancel.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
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
