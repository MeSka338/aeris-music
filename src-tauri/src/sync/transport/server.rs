use super::{
    protocol::*,
    rpc::{Server, rpc},
};
use crate::repository::{Repository, Result};
use crate::sync::{Journal, Session, Shared, discovery, now, secrets, storage, update};
use axum::{Router, extract::DefaultBodyLimit, routing::post};
use axum_server::{Handle, tls_rustls::RustlsConfig};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use std::{path::PathBuf, time::Duration};
use uuid::Uuid;

pub struct Host {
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
    let (cert, key) = credentials(&dir)?;
    let (id, name) = {
        let r = Repository::open(&dir)?;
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
        return Err("Нет локального сетевого адреса. Подключите компьютер к домашней сети.".into());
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
    let config = RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
        .await
        .map_err(|e| e.to_string())?;
    let handle = Handle::new();
    let announcement = discovery::publish(&id, port).ok();
    let pending = {
        let r = Repository::open(&dir)?;
        r.get::<Journal>("sync_journal")?
    };
    {
        let mut r = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        r.host = Some(Host {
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
        app: Some(app.clone()),
        dir,
        service: s.clone(),
    };
    let router = Router::new()
        .route("/rpc", post(rpc))
        .layer(DefaultBodyLimit::max(16 * 1024 * 1024))
        .with_state(server);
    let waiting_id = s
        .inner
        .lock()
        .map_err(|_| "Сеанс недоступен")?
        .view
        .session_id
        .clone();
    let timeout_service = s.clone();
    let timeout_app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(600)).await;
        let waiting = timeout_service
            .inner
            .lock()
            .map(|r| r.view.stage == "waiting" && r.view.session_id == waiting_id)
            .unwrap_or(false);
        if waiting {
            stop_host(&timeout_service);
            update(&timeout_app, &timeout_service, |v| {
                v.stage = "cancelled".into();
                v.qr = None;
                v.qr_svg = None;
                v.message = Some("Время ожидания истекло. Подготовьте соединение заново.".into());
            });
        }
    });
    let clone = s.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = axum_server::from_tcp_rustls(listener, config)
            .handle(handle)
            .serve(router.into_make_service())
            .await
        {
            update(&app, &clone, |v| {
                v.stage = "error".into();
                v.message = Some(format!("Соединение остановлено: {e}"));
            });
        }
    });
    Ok(())
}
pub(super) fn stop_host(s: &Shared) {
    if let Ok(mut r) = s.inner.lock() {
        if let Some(h) = r.host.take() {
            h.handle.graceful_shutdown(Some(Duration::from_secs(2)));
            drop(h.announcement);
        }
    }
}
