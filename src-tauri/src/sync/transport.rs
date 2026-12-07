use super::{
    discovery,
    storage::{self},
    *,
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State as AxumState},
    http::{HeaderMap, StatusCode},
    routing::post,
};
use axum_server::{Handle, tls_rustls::RustlsConfig};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{net::ToSocketAddrs, time::Duration};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pairing {
    pub version: u32,
    pub device_id: String,
    pub name: String,
    pub hosts: Vec<String>,
    pub port: u16,
    pub certificate: String,
    pub fingerprint: String,
    pub secret: String,
    pub expires_at: u64,
}
pub struct Host {
    pub handle: Handle,
    pub announcement: Option<discovery::Announcement>,
    pub pairing: Pairing,
    pub owner: Option<String>,
}
#[derive(Clone)]
pub struct Link {
    pub client: reqwest::Client,
    pub url: String,
    pub peer: Peer,
    pub token: String,
    pub device_id: String,
}
#[derive(Clone)]
struct Server {
    app: Option<tauri::AppHandle>,
    dir: PathBuf,
    service: Shared,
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
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Request {
    Hello {
        version: u32,
        device_id: String,
        name: String,
        secret: Option<String>,
    },
    Snapshot,
    Preview {
        hash: String,
    },
    Prepare {
        id: String,
        expected_revision: u64,
        result: Snapshot,
        client: Snapshot,
    },
    Status {
        id: String,
    },
    Progress {
        id: String,
        completed: u64,
        total: u64,
    },
    Read {
        id: String,
        blob: Blob,
        offset: u64,
    },
    Offset {
        id: String,
        blob: Blob,
    },
    Write {
        id: String,
        blob: Blob,
        offset: u64,
        bytes: String,
    },
    Apply {
        id: String,
    },
    Confirm {
        id: String,
    },
    Cancel {
        id: String,
    },
}
fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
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
async fn rpc(
    AxumState(server): AxumState<Server>,
    headers: HeaderMap,
    Json(request): Json<Request>,
) -> std::result::Result<Json<Value>, (StatusCode, Json<Value>)> {
    let result = process(&server, &headers, request);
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
                    return Ok(json!({"phase":j.phase}));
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
            let mut j = journal(&r, &id, &peer)?;
            storage::apply(&mut r, &id, &j.result, &peer)?;
            j.phase = "applied".into();
            r.set("sync_journal", &j)?;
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
                if j.id != id || j.peer.id != peer || j.phase != "applied" {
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
            stop_host(&server.service);
            Ok(json!({"confirmed":true}))
        }
        Request::Cancel { id } => {
            let r = Repository::open(&server.dir)?;
            if let Some(j) = r.get::<Journal>("sync_journal")? {
                if j.id != id || j.peer.id != peer {
                    return Err("Другой сеанс уже использует библиотеку".into());
                }
                if j.phase == "applied" {
                    return Err("Изменения уже применены. Продолжите подтверждение.".into());
                }
                r.remove("sync_journal")?;
                if r.get::<String>("sync_lock")?.as_deref() == Some(&id) {
                    r.remove("sync_lock")?;
                }
            }
            drop(r);
            server.update(|v| {
                v.stage = "cancelled".into();
                v.locked = false;
                v.message = Some("Синхронизация отменена".into());
            });
            stop_host(&server.service);
            Ok(json!({"cancelled":true}))
        }
    }
}
fn stop_host(s: &Shared) {
    if let Ok(mut r) = s.inner.lock() {
        if let Some(h) = r.host.take() {
            h.handle.graceful_shutdown(Some(Duration::from_secs(2)));
            drop(h.announcement);
        }
    }
}
async fn call<T: DeserializeOwned>(link: &Link, request: &Request) -> Result<T> {
    let response = link
        .client
        .post(&link.url)
        .header("x-aero-device", &link.device_id)
        .bearer_auth(&link.token)
        .json(request)
        .send()
        .await
        .map_err(|e| {
            format!("Соединение прервано. Проверьте Wi-Fi, доступ к локальной сети в настройках и открытое приложение на компьютере: {e}")
        })?;
    let status = response.status();
    let value: Value = response
        .json()
        .await
        .map_err(|_| "Некорректный ответ устройства")?;
    if !status.is_success() {
        return Err(value
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("Ошибка устройства")
            .into());
    }
    serde_json::from_value(value).map_err(|e| e.to_string())
}
async fn make_link(peer: Peer, device_id: String, token: String) -> Result<Link> {
    let cert = reqwest::Certificate::from_pem(peer.certificate.as_bytes())
        .map_err(|_| "Некорректный сертификат устройства")?;
    let mut last =
        "Компьютер не найден. Подготовьте соединение или отсканируйте новый QR-код.".to_string();
    for host in &peer.hosts {
        let addresses = match (host.as_str(), peer.port).to_socket_addrs() {
            Ok(v) => v.collect::<Vec<_>>(),
            Err(_) => continue,
        };
        for address in addresses {
            let lan = match address.ip() {
                std::net::IpAddr::V4(ip) => ip.is_private() || ip.is_link_local(),
                std::net::IpAddr::V6(ip) => ip.is_unique_local() || ip.is_unicast_link_local(),
            };
            if !lan || address.ip().is_loopback() || address.ip().is_unspecified() {
                continue;
            }
            let client = reqwest::Client::builder()
                .no_proxy()
                .tls_built_in_root_certs(false)
                .add_root_certificate(cert.clone())
                .resolve("aero-sync.local", address)
                .connect_timeout(Duration::from_secs(3))
                .timeout(Duration::from_secs(30))
                .build()
                .map_err(|e| e.to_string())?;
            let link = Link {
                client,
                url: format!("https://aero-sync.local:{}/rpc", peer.port),
                peer: peer.clone(),
                token: token.clone(),
                device_id: device_id.clone(),
            };
            // Empty-token links are used only for one-time QR authentication.
            if token.is_empty() {
                return Ok(link);
            }
            match call::<Value>(
                &link,
                &Request::Hello {
                    version: 1,
                    device_id: device_id.clone(),
                    name: "".into(),
                    secret: None,
                },
            )
            .await
            {
                Ok(_) => return Ok(link),
                Err(e) => last = e,
            }
        }
    }
    Err(last)
}
pub async fn connect(
    app: tauri::AppHandle,
    dir: PathBuf,
    s: Shared,
    qr: Option<String>,
    peer_id: Option<String>,
) -> Result<()> {
    let (device_id, name) = {
        let r = Repository::open(&dir)?;
        storage::device(&r)?
    };
    let link = if let Some(qr) = qr {
        let raw = qr
            .strip_prefix("aero-sync:")
            .ok_or("Это не QR-код синхронизации aero")?;
        let bytes = URL_SAFE_NO_PAD
            .decode(raw)
            .map_err(|_| "Повреждён QR-код")?;
        if bytes.len() > 16 * 1024 {
            return Err("Некорректный QR-код".into());
        }
        let pairing: Pairing = serde_json::from_slice(&bytes).map_err(|_| "Повреждён QR-код")?;
        if pairing.version != 1 {
            return Err("Версии приложений несовместимы".into());
        }
        if hash(pairing.certificate.as_bytes()) != pairing.fingerprint {
            return Err("Сертификат не соответствует QR-коду".into());
        }
        if pairing.device_id == device_id {
            return Err("Нельзя синхронизировать устройство с собой".into());
        }
        let peer = Peer {
            id: pairing.device_id,
            name: pairing.name,
            certificate: pairing.certificate,
            hosts: pairing.hosts,
            port: pairing.port,
        };
        let mut last = None;
        let mut paired = None;
        for host in &peer.hosts {
            let mut candidate = peer.clone();
            candidate.hosts = vec![host.clone()];
            let attempt = async {
                let mut link = make_link(candidate, device_id.clone(), "".into()).await?;
                let response: Value = call(
                    &link,
                    &Request::Hello {
                        version: 1,
                        device_id: device_id.clone(),
                        name: name.clone(),
                        secret: Some(pairing.secret.clone()),
                    },
                )
                .await?;
                link.token = response["token"]
                    .as_str()
                    .ok_or("Нет ключа сопряжения")?
                    .into();
                link.peer = peer.clone();
                Ok::<_, String>(link)
            }
            .await;
            match attempt {
                Ok(link) => {
                    paired = Some(link);
                    break;
                }
                Err(e) => last = Some(e),
            }
        }
        let link = paired.ok_or_else(|| last.unwrap_or("Компьютер не найден".into()))?;
        secrets::set(&format!("peer/{}", link.peer.id), &link.token)?;
        let r = Repository::open(&dir)?;
        save_peer(&r, &link.peer)?;
        link
    } else {
        let id = peer_id.ok_or("Выберите компьютер")?;
        let mut peer = {
            let r = Repository::open(&dir)?;
            let peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
            peers
                .into_iter()
                .find(|p| p.id == id)
                .ok_or("Устройство не связано")?
        };
        update(&app, &s, |v| {
            v.stage = "discovering".into();
        });
        let found = tauri::async_runtime::spawn_blocking(discovery::discover)
            .await
            .map_err(|e| e.to_string())?
            .unwrap_or_default();
        if let Some(endpoint) = found.into_iter().find(|p| p.device_id == id) {
            peer.hosts = vec![endpoint.host];
            peer.port = endpoint.port;
        }
        make_link(
            peer,
            device_id.clone(),
            secrets::get(&format!("peer/{id}"))?
                .ok_or("Ключ сопряжения отсутствует. Отсканируйте QR-код заново.")?,
        )
        .await?
    };
    let pending = {
        let r = Repository::open(&dir)?;
        r.get::<Journal>("sync_journal")?
    };
    {
        let mut rt = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        rt.link = Some(link.clone());
    }
    if let Some(j) = pending.as_ref() {
        if j.peer.id != link.peer.id {
            return Err("Продолжите или отмените сеанс с предыдущим устройством".into());
        }
        if j.phase != "review" {
            update(&app, &s, |v| {
                v.session_id = j.id.clone();
                v.stage = "interrupted".into();
                v.role = "client".into();
                v.peer_name = Some(link.peer.name);
                v.plan = Some(Plan {
                    result: j.result.clone(),
                    ..Default::default()
                });
                v.message = Some("Можно продолжить сохранённую передачу".into());
                v.locked = true;
            });
            return Ok(());
        }
    }
    update(&app, &s, |v| {
        v.stage = "preparing".into();
        v.message = Some("Подготавливаем и сравниваем коллекции".into());
    });
    let remote: Snapshot = call(&link, &Request::Snapshot).await?;
    storage::validate_snapshot(&remote)?;
    if remote.device_id != link.peer.id {
        return Err("Ответ пришёл от другого устройства. Выполните сопряжение заново.".into());
    }
    let local = storage::snapshot(&dir)?;
    let r = Repository::open(&dir)?;
    let base = r.get::<Snapshot>(&format!("baseline/{}", link.peer.id))?;
    let reusable = pending
        .as_ref()
        .filter(|j| j.phase == "review" && j.local == local && j.remote == remote);
    let decisions = reusable.map(|j| j.decisions.clone()).unwrap_or_default();
    let plan = merge::plan(&local, &remote, base.as_ref(), &decisions)?;
    let id = reusable
        .map(|j| j.id.clone())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let j = Journal {
        id: id.clone(),
        peer: link.peer.clone(),
        local,
        remote,
        decisions,
        result: plan.result.clone(),
        phase: "review".into(),
    };
    r.set("sync_journal", &j)?;
    save_peer(&r, &link.peer)?;
    drop(r);
    update(&app, &s, |v| {
        v.session_id = id;
        v.role = "client".into();
        v.peer_name = Some(link.peer.name);
        v.stage = "review".into();
        v.plan = Some(plan);
        v.message = None;
        v.locked = false;
    });
    Ok(())
}
pub async fn transfer(app: tauri::AppHandle, dir: PathBuf, s: Shared) -> Result<()> {
    let (link, cancel) = {
        let rt = s.inner.lock().map_err(|_| "Сеанс недоступен")?;
        (rt.link.clone().ok_or("Нет соединения")?, rt.cancel.clone())
    };
    let mut j = {
        let r = Repository::open(&dir)?;
        r.get::<Journal>("sync_journal")?
            .ok_or("Нет плана передачи")?
    };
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
    if cancelled(&cancel) {
        return Err("Передача приостановлена".into());
    }
    update(&app, &s, |v| {
        v.stage = "preparing".into();
        v.plan = None;
        v.locked = true;
        v.message = Some("Проверяем место и готовность устройств".into());
    });
    let status: Value = call(&link, &Request::Status { id: j.id.clone() }).await?;
    if status["phase"] == "missing" {
        let _: Value = call(
            &link,
            &Request::Prepare {
                id: j.id.clone(),
                expected_revision: j.remote.revision,
                result: j.result.clone(),
                client: j.local.clone(),
            },
        )
        .await?;
    }
    if status["phase"] != "applied" && status["phase"] != "confirmed" {
        j.phase = "prepared".into();
        {
            let r = Repository::open(&dir)?;
            r.set("sync_journal", &j)?;
        }
        let local_missing = {
            let r = Repository::open(&dir)?;
            storage::missing(&r, &j.result)?
        };
        let mut remote_missing = Vec::new();
        for blob in j.result.blobs() {
            let v: Value = call(
                &link,
                &Request::Offset {
                    id: j.id.clone(),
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
        update(&app, &s, |v| {
            v.stage = "transferring".into();
            v.total = total;
            v.completed = 0;
            v.message = None;
        });
        for blob in local_missing {
            let mut offset = {
                let r = Repository::open(&dir)?;
                storage::offset(&r, &j.id, &blob)?
            };
            completed += offset;
            while offset < blob.size {
                if cancelled(&cancel) {
                    return Err(
                        "Передача приостановлена. Продолжите, когда оба приложения будут открыты."
                            .into(),
                    );
                }
                let v: Value = call(
                    &link,
                    &Request::Read {
                        id: j.id.clone(),
                        blob: blob.clone(),
                        offset,
                    },
                )
                .await?;
                let bytes = STANDARD
                    .decode(v["bytes"].as_str().ok_or("Некорректный блок")?)
                    .map_err(|_| "Повреждён блок")?;
                let next = {
                    let r = Repository::open(&dir)?;
                    storage::write_block(&r, &j.id, &blob, offset, &bytes)?
                };
                completed += next - offset;
                offset = next;
                update(&app, &s, |v| {
                    v.completed = completed;
                });
                let _: Value = call(
                    &link,
                    &Request::Progress {
                        id: j.id.clone(),
                        completed,
                        total,
                    },
                )
                .await?;
            }
        }
        for blob in remote_missing {
            let v: Value = call(
                &link,
                &Request::Offset {
                    id: j.id.clone(),
                    blob: blob.clone(),
                },
            )
            .await?;
            let mut offset = v["offset"].as_u64().ok_or("Некорректное смещение")?;
            completed += offset;
            while offset < blob.size {
                if cancelled(&cancel) {
                    return Err("Передача приостановлена. Продолжите вручную.".into());
                }
                let bytes = {
                    let r = Repository::open(&dir)?;
                    storage::read_block(&r, &blob, offset)?
                };
                let v: Value = call(
                    &link,
                    &Request::Write {
                        id: j.id.clone(),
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
                completed += next - offset;
                offset = next;
                update(&app, &s, |v| {
                    v.completed = completed;
                });
                let _: Value = call(
                    &link,
                    &Request::Progress {
                        id: j.id.clone(),
                        completed,
                        total,
                    },
                )
                .await?;
            }
        }
        if cancelled(&cancel) {
            return Err("Передача приостановлена".into());
        }
        update(&app, &s, |v| {
            v.stage = "applying".into();
            v.message = Some("Применяем проверенные изменения".into());
        });
        let _: Value = call(&link, &Request::Apply { id: j.id.clone() }).await?;
    }
    // Once either side commits, cancellation is unsafe; complete idempotently.
    update(&app, &s, |v| {
        v.stage = "confirming".into();
        v.message = Some("Подтверждаем результат на обоих устройствах".into());
    });
    {
        let mut r = Repository::open(&dir)?;
        storage::apply(&mut r, &j.id, &j.result, &j.peer.id)?;
        j.phase = "applied".into();
        r.set("sync_journal", &j)?;
    }
    changed(&app);
    if status["phase"] != "confirmed" {
        let _: Value = call(&link, &Request::Confirm { id: j.id.clone() }).await?;
    }
    {
        let mut r = Repository::open(&dir)?;
        storage::confirm(&mut r, &j.id, &j.peer.id)?;
    }
    update(&app, &s, |v| {
        v.stage = "completed".into();
        v.completed = v.total;
        v.locked = false;
        v.message = Some("Коллекции синхронизированы".into());
    });
    if let Ok(mut rt) = s.inner.lock() {
        rt.link = None;
    }
    Ok(())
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
        if j.phase == "applied" {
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

fn preview_data(r: &Repository, blob: &Blob) -> Result<Value> {
    if blob.size > storage::BLOCK {
        return Err("Обложка слишком большая для предпросмотра".into());
    }
    let bytes = storage::read_block(r, blob, 0)?;
    let mime = if blob.extension == "png" {
        "image/png"
    } else {
        "image/jpeg"
    };
    Ok(json!({"url":format!("data:{mime};base64,{}",STANDARD.encode(bytes))}))
}
pub async fn preview(
    app: tauri::AppHandle,
    s: Shared,
    side: String,
    hash: String,
) -> Result<String> {
    let value = if side == "local" {
        let r = Repository::open(&root(&app)?)?;
        let j = r.get::<Journal>("sync_journal")?.ok_or("Нет сравнения")?;
        let blob = j
            .local
            .tracks
            .iter()
            .filter_map(|t| t.cover.as_ref())
            .find(|b| b.hash == hash)
            .ok_or("Обложка не найдена")?;
        preview_data(&r, blob)?
    } else if side == "remote" {
        let link = s
            .inner
            .lock()
            .map_err(|_| "Нет соединения")?
            .link
            .clone()
            .ok_or("Нет соединения")?;
        call::<Value>(&link, &Request::Preview { hash }).await?
    } else {
        return Err("Некорректная сторона".into());
    };
    Ok(value["url"].as_str().ok_or("Некорректная обложка")?.into())
}

#[cfg(test)]
mod tests {
    use super::super::storage::tests::{Temp, fixture};
    use super::*;
    #[test]
    fn https_pairing_transfer_commit_and_lost_confirmation_are_recoverable() {
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let computer = Temp::new();
            let phone = Temp::new();
            let a = fixture(&computer.0, "desktop", &vec![7u8; 8192]);
            let b = fixture(&phone.0, "iphone", &vec![8u8; 16384]);
            let rcgen::CertifiedKey { cert, key_pair } =
                rcgen::generate_simple_self_signed(vec!["aero-sync.local".into()]).unwrap();
            let cert = cert.pem();
            let key = key_pair.serialize_pem();
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.set_nonblocking(true).unwrap();
            let port = listener.local_addr().unwrap().port();
            let handle = Handle::new();
            let s = Arc::new(Service::default());
            let secret = token();
            s.inner.lock().unwrap().host = Some(Host {
                handle: handle.clone(),
                announcement: None,
                pairing: Pairing {
                    version: 1,
                    device_id: a.device_id.clone(),
                    name: "Mac".into(),
                    hosts: vec!["127.0.0.1".into()],
                    port,
                    certificate: cert.clone(),
                    fingerprint: hash(cert.as_bytes()),
                    secret: secret.clone(),
                    expires_at: now() + 120,
                },
                owner: None,
            });
            let server = Server {
                app: None,
                dir: computer.0.clone(),
                service: s.clone(),
            };
            let router = Router::new()
                .route("/rpc", post(rpc))
                .layer(DefaultBodyLimit::max(16 * 1024 * 1024))
                .with_state(server);
            let config = RustlsConfig::from_pem(cert.as_bytes().to_vec(), key.into_bytes())
                .await
                .unwrap();
            let h = handle.clone();
            let task = tokio::spawn(async move {
                axum_server::from_tcp_rustls(listener, config)
                    .handle(h)
                    .serve(router.into_make_service())
                    .await
                    .unwrap();
            });
            let client = reqwest::Client::builder()
                .no_proxy()
                .tls_built_in_root_certs(false)
                .add_root_certificate(reqwest::Certificate::from_pem(cert.as_bytes()).unwrap())
                .resolve(
                    "aero-sync.local",
                    ("127.0.0.1", port)
                        .to_socket_addrs()
                        .unwrap()
                        .next()
                        .unwrap(),
                )
                .timeout(Duration::from_secs(5))
                .build()
                .unwrap();
            let mut link = Link {
                client,
                url: format!("https://aero-sync.local:{port}/rpc"),
                peer: Peer {
                    id: a.device_id.clone(),
                    name: "Mac".into(),
                    certificate: cert,
                    hosts: vec![],
                    port,
                },
                device_id: b.device_id.clone(),
                token: "".into(),
            };
            assert!(call::<Value>(&link, &Request::Snapshot).await.is_err());
            let hello: Value = call(
                &link,
                &Request::Hello {
                    version: 1,
                    device_id: b.device_id.clone(),
                    name: "iPhone".into(),
                    secret: Some(secret.clone()),
                },
            )
            .await
            .unwrap();
            link.token = hello["token"].as_str().unwrap().into();
            assert!(
                call::<Value>(
                    &link,
                    &Request::Hello {
                        version: 1,
                        device_id: b.device_id.clone(),
                        name: "iPhone".into(),
                        secret: Some(secret)
                    }
                )
                .await
                .is_err()
            );
            let remote: Snapshot = call(&link, &Request::Snapshot).await.unwrap();
            assert_eq!(remote.tracks.len(), 1);
            let plan = merge::plan(&b, &remote, None, &Decisions::default()).unwrap();
            assert_eq!(plan.result.tracks.len(), 2);
            let id = Uuid::new_v4().to_string();
            let _: Value = call(
                &link,
                &Request::Prepare {
                    id: id.clone(),
                    expected_revision: a.revision,
                    result: plan.result.clone(),
                    client: b.clone(),
                },
            )
            .await
            .unwrap();
            {
                let r = Repository::open(&computer.0).unwrap();
                assert!(r.ensure_writable().is_err());
            }
            for blob in &plan.to_remote {
                let data = {
                    let r = Repository::open(&phone.0).unwrap();
                    storage::read_block(&r, blob, 0).unwrap()
                };
                let partial = 1000;
                let _: Value = call(
                    &link,
                    &Request::Write {
                        id: id.clone(),
                        blob: blob.clone(),
                        offset: 0,
                        bytes: STANDARD.encode(&data[..partial]),
                    },
                )
                .await
                .unwrap();
                let status: Value = call(
                    &link,
                    &Request::Offset {
                        id: id.clone(),
                        blob: blob.clone(),
                    },
                )
                .await
                .unwrap();
                assert_eq!(status["offset"], partial);
                let _: Value = call(
                    &link,
                    &Request::Write {
                        id: id.clone(),
                        blob: blob.clone(),
                        offset: partial as u64,
                        bytes: STANDARD.encode(&data[partial..]),
                    },
                )
                .await
                .unwrap();
            }
            for blob in &plan.to_local {
                let data: Value = call(
                    &link,
                    &Request::Read {
                        id: id.clone(),
                        blob: blob.clone(),
                        offset: 0,
                    },
                )
                .await
                .unwrap();
                let r = Repository::open(&phone.0).unwrap();
                r.set("sync_lock", &id).unwrap();
                storage::write_block(
                    &r,
                    &id,
                    blob,
                    0,
                    &STANDARD.decode(data["bytes"].as_str().unwrap()).unwrap(),
                )
                .unwrap();
                r.set("collections_migrated", &true).unwrap();
            }
            let mut forbidden = plan.result.tracks[0].audio.clone();
            forbidden.hash = "0".repeat(64);
            assert!(
                call::<Value>(
                    &link,
                    &Request::Read {
                        id: id.clone(),
                        blob: forbidden,
                        offset: 0
                    }
                )
                .await
                .is_err()
            );
            let _: Value = call(&link, &Request::Apply { id: id.clone() })
                .await
                .unwrap();
            // Simulate the client disappearing after the computer commits, before confirmation.
            let status: Value = call(&link, &Request::Status { id: id.clone() })
                .await
                .unwrap();
            assert_eq!(status["phase"], "applied");
            let _: Value = call(&link, &Request::Apply { id: id.clone() })
                .await
                .unwrap();
            {
                let mut r = Repository::open(&phone.0).unwrap();
                storage::apply(&mut r, &id, &plan.result, &a.device_id).unwrap();
            }
            let _: Value = call(&link, &Request::Confirm { id: id.clone() })
                .await
                .unwrap();
            {
                let mut r = Repository::open(&phone.0).unwrap();
                storage::confirm(&mut r, &id, &a.device_id).unwrap();
            }
            let phone_snapshot = storage::snapshot(&phone.0).unwrap();
            let desktop_snapshot = storage::snapshot(&computer.0).unwrap();
            assert_eq!(phone_snapshot.tracks, desktop_snapshot.tracks);
            assert_eq!(phone_snapshot.tracks.len(), 2);
            {
                let r = Repository::open(&computer.0).unwrap();
                assert!(r.ensure_writable().is_ok());
                assert!(
                    r.get::<bool>(&format!("confirmed/{id}/{}", b.device_id))
                        .unwrap()
                        .unwrap()
                );
            }
            let repeated = merge::plan(
                &phone_snapshot,
                &desktop_snapshot,
                Some(&plan.result),
                &Decisions::default(),
            )
            .unwrap();
            assert!(
                repeated.conflicts.is_empty()
                    && repeated.to_local.is_empty()
                    && repeated.to_remote.is_empty()
            );
            handle.shutdown();
            task.await.unwrap();
        });
    }
}
