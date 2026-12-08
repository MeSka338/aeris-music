use super::{
    client::{Link, call},
    protocol::*,
    rpc::{Server, rpc},
    server::Host,
};
use crate::sync::storage::tests::{Temp, fixture};
use crate::sync::*;
use axum::{Router, extract::DefaultBodyLimit, routing::post};
use axum_server::{Handle, tls_rustls::RustlsConfig};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::Value;
use std::{net::ToSocketAddrs, time::Duration};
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
        let gate = Arc::new(Mutex::new(()));
        s.inner.lock().unwrap().host = Some(Host {
            generation: "https-test".into(),
            gate: gate.clone(),
            active: false,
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
            generation: "https-test".into(),
            gate,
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
        let other_id = Uuid::new_v4().to_string();
        secrets::set(&format!("peer/{other_id}"), "other-token").unwrap();
        let mut other = link.clone();
        other.device_id = other_id;
        other.token = "other-token".into();
        assert!(
            call::<Value>(&other, &Request::Snapshot)
                .await
                .unwrap_err()
                .contains("другим устройством")
        );
        s.inner.lock().unwrap().host.as_mut().unwrap().generation = "replacement".into();
        assert!(
            call::<Value>(&link, &Request::Snapshot)
                .await
                .unwrap_err()
                .contains("не активен")
        );
        s.inner.lock().unwrap().host.as_mut().unwrap().generation = "https-test".into();
        let plan = merge::plan(&b, &remote, None, &Decisions::default()).unwrap();
        assert_eq!(plan.result.tracks.len(), 2);
        let id = Uuid::new_v4().to_string();
        let stale = call::<Value>(
            &link,
            &Request::Prepare {
                id: Uuid::new_v4().to_string(),
                expected_revision: a.revision + 1,
                result: plan.result.clone(),
                client: b.clone(),
            },
        )
        .await;
        assert!(stale.unwrap_err().contains("изменилась"));
        {
            let r = Repository::open(&computer.0).unwrap();
            assert!(r.get::<String>("sync_lock").unwrap().is_none());
        }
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
        // Older versions could leave the journal phase stale after commit.
        {
            let r = Repository::open(&computer.0).unwrap();
            let mut journal = r.get::<Journal>("sync_journal").unwrap().unwrap();
            assert_eq!(journal.phase, "applied");
            journal.phase = "prepared".into();
            r.set("sync_journal", &journal).unwrap();
        }
        assert!(
            call::<Value>(&link, &Request::Cancel { id: id.clone() })
                .await
                .is_err()
        );
        {
            let r = Repository::open(&computer.0).unwrap();
            assert_eq!(r.get::<String>("sync_lock").unwrap(), Some(id.clone()));
            assert_eq!(r.get::<Journal>("sync_journal").unwrap().unwrap().id, id);
        }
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
