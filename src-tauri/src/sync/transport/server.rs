use super::{
    protocol::*,
    rpc::{Server, rpc},
};
use crate::repository::{Repository, Result};
use crate::sync::{Journal, Session, Shared, discovery, now, secrets, storage, update};
use axum::{Router, extract::DefaultBodyLimit, routing::post};
use axum_server::{Handle, tls_rustls::RustlsConfig};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

pub struct Host {
    pub(super) generation: String,
    pub(super) gate: Arc<Mutex<()>>,
    pub(super) active: bool,
    pub handle: Handle,
    pub announcement: Option<discovery::Announcement>,
    pub(super) pairing: Pairing,
    pub owner: Option<String>,
}
fn credentials(dir: &std::path::Path) -> Result<(String, String)> {
    let r = Repository::open(dir)?;
    if let Some(cert) = r.get::<String>("sync_certificate")? {
        let key =
            secrets::get("tls-private-key")?.ok_or("Ключ компьютера отсутствует в Keychain")?;
        return Ok((cert, key));
    }
    let rcgen::CertifiedKey { cert, key_pair } =
        rcgen::generate_simple_self_signed(vec!["aero-sync.local".into()])
            .map_err(|e| e.to_string())?;
    let pem = cert.pem();
    let key = key_pair.serialize_pem();
    secrets::set("tls-private-key", &key)?;
    r.set("sync_certificate", &pem)?;
    Ok((pem, key))
}
pub async fn host(app: tauri::AppHandle, dir: PathBuf, s: Shared) -> Result<()> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let prepare_dir = dir.clone();
    let (cert, key, id, port, listener, pairing, qr, svg) = crate::blocking::run(move || {
        let (cert, key) = credentials(&prepare_dir)?;
        let (id, name) = {
            let r = Repository::open(&prepare_dir)?;
            storage::device(&r)?
        };
        let listener = std::net::TcpListener::bind("0.0.0.0:0")
            .map_err(|e| format!("Не удалось открыть соединение: {e}"))?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let mut hosts: Vec<_> = if_addrs::get_if_addrs()
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter_map(|i| match i.ip() {
                std::net::IpAddr::V4(ip) if ip.is_private() && !ip.is_loopback() => {
                    Some(ip.to_string())
                }
                _ => None,
            })
            .collect();
        hosts.sort();
        hosts.dedup();
        if hosts.is_empty() {
            return Err(
                "Нет локального сетевого адреса. Подключите компьютер к домашней сети.".into(),
            );
        }
        let pairing = Pairing {
            version: 1,
            device_id: id.clone(),
            name,
            hosts,
            port,
            certificate: cert.clone(),
            fingerprint: hash(cert.as_bytes()),
            secret: token(),
            expires_at: now() + 120,
        };
        let qr = format!(
            "aero-sync:{}",
            URL_SAFE_NO_PAD.encode(serde_json::to_vec(&pairing).map_err(|e| e.to_string())?)
        );
        let svg = qrcode::QrCode::new(qr.as_bytes())
            .map_err(|e| e.to_string())?
            .render::<qrcode::render::svg::Color>()
            .min_dimensions(320, 320)
            .dark_color(qrcode::render::svg::Color("#151617"))
            .light_color(qrcode::render::svg::Color("#ffffff"))
            .build();
        Ok((cert, key, id, port, listener, pairing, qr, svg))
    })
    .await?;
    let config = RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
        .await
        .map_err(|e| e.to_string())?;
    let handle = Handle::new();
    let announcement = crate::blocking::run(move || Ok(discovery::publish(&id, port).ok())).await?;
    let pending =
        crate::sync::io::with_repository(&dir, |r| r.get::<Journal>("sync_journal")).await?;
    crate::sync::session::check_cancelled(&s)?;
    let generation = Uuid::new_v4().to_string();
    let gate = Arc::new(Mutex::new(()));
    {
        let mut r = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        r.host = Some(Host {
            generation: generation.clone(),
            gate: gate.clone(),
            active: false,
            handle: handle.clone(),
            announcement,
            pairing: pairing.clone(),
            owner: pending.as_ref().map(|j| j.peer.id.clone()),
        });
    }
    update(&app, &s, |v| {
        *v = Session {
            session_id: Uuid::new_v4().to_string(),
            stage: "waiting".into(),
            role: "host".into(),
            qr: Some(qr),
            qr_svg: Some(svg),
            expires_at: Some(pairing.expires_at),
            locked: pending.as_ref().is_some_and(|j| j.phase != "review"),
            peer_name: pending.as_ref().map(|j| j.peer.name.clone()),
            ..Default::default()
        };
    });
    let server = Server {
        generation: generation.clone(),
        gate,
        app: Some(app.clone()),
        dir,
        service: s.clone(),
    };
    let router = Router::new()
        .route("/rpc", post(rpc))
        .layer(DefaultBodyLimit::max(16 * 1024 * 1024))
        .with_state(server);
    let waiting_id = generation.clone();
    let timeout_service = s.clone();
    let timeout_app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(600)).await;
        let result =
            crate::blocking::run(move || Ok(finish_host(&timeout_service, &waiting_id, None)))
                .await;
        if let Ok(Some(view)) = result {
            use tauri::Emitter;
            let _ = timeout_app.emit("sync-state", view);
        }
    });
    let clone = s.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = axum_server::from_tcp_rustls(listener, config)
            .handle(handle)
            .serve(router.into_make_service())
            .await
        {
            let result = crate::blocking::run(move || {
                Ok(finish_host(
                    &clone,
                    &generation,
                    Some(format!("Соединение остановлено: {e}")),
                ))
            })
            .await;
            if let Ok(Some(view)) = result {
                use tauri::Emitter;
                let _ = app.emit("sync-state", view);
            }
        }
    });
    Ok(())
}
pub(super) fn stop_host(service: &Shared) {
    let current = service.inner.lock().ok().and_then(|runtime| {
        runtime
            .host
            .as_ref()
            .map(|host| (host.generation.clone(), host.gate.clone()))
    });
    if let Some((generation, gate)) = current {
        let _request = gate.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        stop_claimed_host(service, &generation);
    }
}
// Caller owns this host's request gate (RPC or stop_host).
pub(super) fn stop_claimed_host(service: &Shared, generation: &str) {
    let host = service.inner.lock().ok().and_then(|mut runtime| {
        if runtime
            .host
            .as_ref()
            .is_some_and(|host| host.generation == generation)
        {
            runtime.host.take()
        } else {
            None
        }
    });
    shutdown(host);
}
fn shutdown(host: Option<Host>) {
    if let Some(host) = host {
        host.handle.graceful_shutdown(Some(Duration::from_secs(2)));
        drop(host.announcement);
    }
}
fn finish_host(service: &Shared, generation: &str, failure: Option<String>) -> Option<Session> {
    let gate = service.inner.lock().ok()?.host.as_ref()?.gate.clone();
    let _request = gate.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let (host, view) = {
        let mut runtime = service.inner.lock().ok()?;
        let host = runtime.host.as_ref()?;
        if host.generation != generation {
            return None;
        }
        if failure.is_none() && (runtime.view.stage != "waiting" || host.active || runtime.running)
        {
            return None;
        }
        let host = runtime.host.take();
        runtime.view.stage = if failure.is_some() {
            "error"
        } else {
            "cancelled"
        }
        .into();
        runtime.view.qr = None;
        runtime.view.qr_svg = None;
        runtime.view.message =
            Some(failure.unwrap_or_else(|| {
                "Время ожидания истекло. Подготовьте соединение заново.".into()
            }));
        runtime.view.sequence = service
            .sequence
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
            + 1;
        (host, runtime.view.clone())
    };
    shutdown(host);
    Some(view)
}

#[cfg(test)]
mod lifecycle_tests {
    use super::*;
    use crate::sync::Service;
    use std::sync::Arc;
    fn host(generation: &str, owner: Option<&str>) -> Host {
        Host {
            generation: generation.into(),
            gate: Arc::new(Mutex::new(())),
            active: owner.is_some(),
            handle: Handle::new(),
            announcement: None,
            owner: owner.map(str::to_string),
            pairing: Pairing {
                version: 1,
                device_id: "host".into(),
                name: "Host".into(),
                hosts: vec![],
                port: 0,
                certificate: "".into(),
                fingerprint: "".into(),
                secret: "test".into(),
                expires_at: 0,
            },
        }
    }
    #[test]
    fn waiting_timeout_never_stops_a_peer_that_has_already_claimed_the_host() {
        let service = Arc::new(Service::default());
        {
            let mut r = service.inner.lock().unwrap();
            r.view.stage = "waiting".into();
            r.host = Some(host("current", Some("peer")));
        }
        assert!(finish_host(&service, "current", None).is_none());
        assert!(service.inner.lock().unwrap().host.is_some());
        service.inner.lock().unwrap().host.as_mut().unwrap().active = false;
        assert_eq!(
            finish_host(&service, "current", None).unwrap().stage,
            "cancelled"
        );
        assert!(service.inner.lock().unwrap().host.is_none());
    }
    #[test]
    fn an_old_server_failure_cannot_overwrite_a_replacement_host() {
        let service = Arc::new(Service::default());
        {
            let mut r = service.inner.lock().unwrap();
            r.view.stage = "waiting".into();
            r.host = Some(host("replacement", None));
        }
        assert!(finish_host(&service, "old", Some("old failure".into())).is_none());
        assert_eq!(service.inner.lock().unwrap().view.stage, "waiting");
        assert_eq!(
            finish_host(&service, "replacement", Some("current failure".into()))
                .unwrap()
                .stage,
            "error"
        );
        assert!(service.inner.lock().unwrap().host.is_none());
    }

    #[test]
    fn stopping_drains_the_claimed_request_without_holding_the_runtime_mutex() {
        let service = Arc::new(Service::default());
        let owned = host("current", None);
        let gate = owned.gate.clone();
        service.inner.lock().unwrap().host = Some(owned);
        let request = gate.lock().unwrap();
        let stopping = service.clone();
        let (done_tx, done_rx) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            stop_host(&stopping);
            done_tx.send(()).unwrap();
        });
        assert!(done_rx.recv_timeout(Duration::from_millis(20)).is_err());
        assert!(service.inner.lock().unwrap().host.is_some());
        drop(request);
        done_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        worker.join().unwrap();
        assert!(service.inner.lock().unwrap().host.is_none());
    }
    #[test]
    fn poisoned_request_gate_does_not_prevent_owned_resource_teardown() {
        let service = Arc::new(Service::default());
        let owned = host("current", None);
        let gate = owned.gate.clone();
        service.inner.lock().unwrap().host = Some(owned);
        let failed = std::panic::catch_unwind(move || {
            let _request = gate.lock().unwrap();
            panic!("request failed");
        });
        assert!(failed.is_err());
        stop_host(&service);
        assert!(service.inner.lock().unwrap().host.is_none());
    }
}
