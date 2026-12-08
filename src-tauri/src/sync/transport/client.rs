use super::protocol::*;
use crate::repository::Result;
use crate::sync::model::{Plan, Snapshot};
use crate::sync::{Journal, Peer, Shared, discovery, merge, save_peer, secrets, storage, update};
use crate::sync::{io::with_repository, session};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::{path::PathBuf, time::Duration};
use uuid::Uuid;

#[derive(Clone)]
pub struct Link {
    pub client: reqwest::Client,
    pub url: String,
    pub peer: Peer,
    pub token: String,
    pub device_id: String,
}
pub(super) async fn call<T: DeserializeOwned>(link: &Link, request: &Request) -> Result<T> {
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
        let addresses = match tokio::net::lookup_host((host.as_str(), peer.port)).await {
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
    let (device_id, name) = with_repository(&dir, |r| storage::device(r)).await?;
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
        let peer = link.peer.clone();
        let token = link.token.clone();
        with_repository(&dir, move |r| {
            secrets::set(&format!("peer/{}", peer.id), &token)?;
            save_peer(r, &peer)
        })
        .await?;
        link
    } else {
        let id = peer_id.ok_or("Выберите компьютер")?;
        let lookup = id.clone();
        let mut peer = with_repository(&dir, move |r| {
            let peers: Vec<Peer> = r.get("sync_peers")?.unwrap_or_default();
            peers
                .into_iter()
                .find(|p| p.id == lookup)
                .ok_or_else(|| "Устройство не связано".into())
        })
        .await?;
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
        let token = crate::blocking::run(move || {
            secrets::get(&format!("peer/{id}"))?
                .ok_or_else(|| "Ключ сопряжения отсутствует. Отсканируйте QR-код заново.".into())
        })
        .await?;
        make_link(peer, device_id.clone(), token).await?
    };
    session::check_cancelled(&s)?;
    let pending = with_repository(&dir, |r| r.get::<Journal>("sync_journal")).await?;
    if pending.as_ref().is_some_and(|j| j.peer.id != link.peer.id) {
        return Err("Продолжите или отмените сеанс с предыдущим устройством".into());
    }
    if let Some(j) = pending.as_ref()
        && j.phase != "review"
    {
        session::install_link(&s, pending.as_ref(), link.clone())?;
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
    update(&app, &s, |v| {
        v.stage = "preparing".into();
        v.message = Some("Подготавливаем и сравниваем коллекции".into());
    });
    let remote: Snapshot = call(&link, &Request::Snapshot).await?;
    storage::validate_snapshot(&remote)?;
    if remote.device_id != link.peer.id {
        return Err("Ответ пришёл от другого устройства. Выполните сопряжение заново.".into());
    }
    session::check_cancelled(&s)?;
    let local_dir = dir.clone();
    let local = crate::blocking::run(move || storage::snapshot(&local_dir)).await?;
    let peer = link.peer.clone();
    let plan = with_repository(&dir, move |r| {
        let base = r.get::<Snapshot>(&format!("baseline/{}", peer.id))?;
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
            peer,
            local,
            remote,
            decisions,
            result: plan.result.clone(),
            phase: "review".into(),
        };
        r.set("sync_journal", &j)?;
        save_peer(r, &j.peer)?;
        Ok((id, plan))
    })
    .await?;
    let (id, plan) = plan;
    session::check_cancelled(&s)?;
    session::install_link(&s, None, link.clone())?;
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
