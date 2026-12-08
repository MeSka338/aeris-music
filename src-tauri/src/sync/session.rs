use super::{Journal, Session, Shared, transport};
use crate::repository::{Repository, Result};
use std::{path::Path, sync::atomic::Ordering};

pub(super) enum Kind {
    Connection,
    Transfer,
    Review,
}

/// Exclusive ownership of a local command/worker, including error reporting.
pub(super) struct Operation {
    service: Shared,
}
impl Operation {
    pub(super) fn acquire(service: &Shared, kind: Kind) -> Result<Self> {
        let mut runtime = service.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if runtime.running {
            return Err("Передача уже идёт".into());
        }
        if runtime.host.is_some() {
            return Err("Сначала завершите текущий сеанс".into());
        }
        if matches!(kind, Kind::Transfer) {
            validate_transfer(&runtime)?;
        }
        runtime.running = true;
        if !matches!(kind, Kind::Review) {
            runtime.cancel.store(false, Ordering::SeqCst);
        }
        Ok(Self {
            service: service.clone(),
        })
    }
    pub(super) fn cancellation(service: &Shared) -> Result<Option<Self>> {
        let mut runtime = service.inner.lock().map_err(|_| "Сеанс недоступен")?;
        if matches!(runtime.view.stage.as_str(), "applying" | "confirming") {
            return Err("Дождитесь подтверждения результата".into());
        }
        runtime.cancel.store(true, Ordering::SeqCst);
        if runtime.running {
            return Ok(None);
        }
        runtime.running = true;
        Ok(Some(Self {
            service: service.clone(),
        }))
    }
    pub(super) fn begin_transfer(&self) -> Result<()> {
        let runtime = self.service.inner.lock().map_err(|_| "Сеанс недоступен")?;
        validate_transfer(&runtime)?;
        runtime.cancel.store(false, Ordering::SeqCst);
        Ok(())
    }
}
impl Drop for Operation {
    fn drop(&mut self) {
        if let Ok(mut runtime) = self.service.inner.lock() {
            runtime.running = false;
        }
    }
}
fn validate_transfer(runtime: &super::Runtime) -> Result<()> {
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
    Ok(())
}
pub(super) fn check_cancelled(service: &Shared) -> Result<()> {
    let runtime = service.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if runtime.cancel.load(Ordering::SeqCst) {
        Err("Подключение приостановлено. Продолжите вручную.".into())
    } else {
        Ok(())
    }
}
pub(super) fn install_link(
    service: &Shared,
    pending: Option<&Journal>,
    link: transport::Link,
) -> Result<()> {
    if pending.is_some_and(|j| j.peer.id != link.peer.id) {
        return Err("Продолжите или отмените сеанс с предыдущим устройством".into());
    }
    let mut runtime = service.inner.lock().map_err(|_| "Сеанс недоступен")?;
    if runtime.cancel.load(Ordering::SeqCst) {
        return Err("Подключение приостановлено. Продолжите вручную.".into());
    }
    runtime.link = Some(link);
    Ok(())
}
pub(super) fn restore(dir: &Path) -> Result<Session> {
    let repository = Repository::open(dir)?;
    let pending = repository.get::<Journal>("sync_journal")?;
    let lock = repository.get::<String>("sync_lock")?;
    let locked = lock.is_some();
    let role = if cfg!(target_os = "ios") {
        "client"
    } else {
        "host"
    }
    .into();
    Ok(match pending {
        Some(journal) => Session {
            session_id: journal.id, stage: "interrupted".into(), role,
            peer_name: Some(journal.peer.name), locked: locked || journal.phase != "review",
            message: Some("Сохранён незавершённый сеанс. Подготовьте компьютер и нажмите «Продолжить» на iPhone.".into()),
            ..Default::default()
        },
        None if locked => Session {
            session_id: lock.unwrap_or_default(),
            stage: "interrupted".into(), role, locked: true,
            message: Some("Сохранена блокировка без журнала синхронизации. Не изменяйте библиотеку до восстановления сеанса.".into()),
            ..Default::default()
        },
        None => Session { stage: "idle".into(), role, ..Default::default() },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::{
        Peer, Service,
        model::{Plan, Snapshot},
        storage::tests::Temp,
    };
    use std::sync::Arc;
    fn link(peer: &str) -> transport::Link {
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        transport::Link {
            client: reqwest::Client::new(),
            url: "https://unused.invalid".into(),
            token: "test".into(),
            device_id: "local".into(),
            peer: Peer {
                id: peer.into(),
                name: peer.into(),
                certificate: "".into(),
                hosts: vec![],
                port: 0,
            },
        }
    }
    fn journal(peer: &str) -> Journal {
        Journal {
            id: "session".into(),
            peer: link(peer).peer,
            local: Snapshot::default(),
            remote: Snapshot::default(),
            decisions: Default::default(),
            result: Snapshot::default(),
            phase: "prepared".into(),
        }
    }
    #[test]
    fn operation_rejects_duplicate_entry_and_releases_after_setup_failure_or_unwind() {
        let service = Arc::new(Service::default());
        let failed = (|| -> Result<()> {
            let _guard = Operation::acquire(&service, Kind::Connection)?;
            assert!(Operation::acquire(&service, Kind::Connection).is_err());
            Err("injected path failure".into())
        })();
        assert!(failed.is_err());
        assert!(!service.inner.lock().unwrap().running);
        let panicked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = Operation::acquire(&service, Kind::Connection).unwrap();
            panic!("setup panic");
        }));
        assert!(panicked.is_err());
        assert!(!service.inner.lock().unwrap().running);
        assert!(Operation::acquire(&service, Kind::Connection).is_ok());
    }
    #[test]
    fn cancel_during_work_only_signals_and_destructive_cancel_excludes_new_workers() {
        let service = Arc::new(Service::default());
        let guard = Operation::acquire(&service, Kind::Connection).unwrap();
        assert!(Operation::cancellation(&service).unwrap().is_none());
        assert!(service.inner.lock().unwrap().cancel.load(Ordering::SeqCst));
        assert!(check_cancelled(&service).is_err());
        drop(guard);
        let cancel = Operation::cancellation(&service).unwrap().unwrap();
        assert!(Operation::acquire(&service, Kind::Connection).is_err());
        drop(cancel);
        service.inner.lock().unwrap().view.stage = "confirming".into();
        assert!(Operation::cancellation(&service).is_err());
    }
    #[test]
    fn transfer_requires_a_link_and_resolved_conflicts_without_leaking_running() {
        let service = Arc::new(Service::default());
        assert!(Operation::acquire(&service, Kind::Transfer).is_err());
        assert!(!service.inner.lock().unwrap().running);
        {
            let mut r = service.inner.lock().unwrap();
            r.link = Some(link("peer"));
            let mut plan = Plan::default();
            plan.conflicts.push(serde_json::from_value(serde_json::json!({"id":"a","title":"Track","field":"title","local":"a","remote":"b","deletion":false})).unwrap());
            r.view.plan = Some(plan);
        }
        assert!(Operation::acquire(&service, Kind::Transfer).is_err());
        service.inner.lock().unwrap().view.plan = None;
        assert!(Operation::acquire(&service, Kind::Transfer).is_ok());
    }
    #[test]
    fn rejected_peer_never_replaces_the_link_for_a_saved_journal() {
        let service = Arc::new(Service::default());
        service.inner.lock().unwrap().link = Some(link("original"));
        assert!(install_link(&service, Some(&journal("original")), link("other")).is_err());
        assert_eq!(
            service.inner.lock().unwrap().link.as_ref().unwrap().peer.id,
            "original"
        );
    }
    #[test]
    fn restart_preserves_pending_and_orphan_locks_instead_of_reporting_idle() {
        let temp = Temp::new();
        {
            let r = Repository::open(&temp.0).unwrap();
            r.set("sync_journal", &journal("peer")).unwrap();
            r.set("sync_lock", &"session").unwrap();
        }
        let pending = restore(&temp.0).unwrap();
        assert_eq!(pending.stage, "interrupted");
        assert!(pending.locked);
        {
            let r = Repository::open(&temp.0).unwrap();
            r.remove("sync_journal").unwrap();
        }
        let orphan = restore(&temp.0).unwrap();
        assert_eq!(orphan.stage, "interrupted");
        assert!(orphan.locked);
    }
}
