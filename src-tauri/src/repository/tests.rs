use super::*;

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("aeris-repository-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn memory(r: &Repository) -> String {
    serde_json::to_string(&r.data).unwrap()
}
fn disk(r: &Repository) -> String {
    r.db.query_row("SELECT body FROM library WHERE id=1", [], |row| row.get(0))
        .unwrap()
}

#[test]
fn closure_failure_restores_memory_as_well_as_sql() {
    let temp = Temp::new();
    let mut repo = Repository::open(&temp.0).unwrap();
    let before = memory(&repo);
    let result: Result<()> = repo.transaction(|r| {
        r.data.collections.favorites.push("not-committed".into());
        r.save()?;
        r.set("transaction-marker", &true)?;
        Err("injected closure failure".into())
    });
    let after_memory = memory(&repo);
    let after_disk = disk(&repo);
    let marker = repo.get::<bool>("transaction-marker").unwrap();
    drop(repo);
    assert!(result.unwrap_err().contains("injected closure failure"));
    assert_eq!(after_disk, before);
    assert_eq!(after_memory, before);
    assert_eq!(marker, None);
}

#[test]
fn commit_failure_rolls_back_memory_sql_and_transaction_lifetime() {
    let temp = Temp::new();
    let mut repo = Repository::open(&temp.0).unwrap();
    repo.db.execute_batch("PRAGMA foreign_keys=ON; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE child(parent_id INTEGER REFERENCES parent(id) DEFERRABLE INITIALLY DEFERRED);").unwrap();
    let before = memory(&repo);
    let result = repo.transaction(|r| {
        r.data.collections.favorites.push("not-committed".into());
        r.save()?;
        r.db.execute("INSERT INTO child(parent_id) VALUES(999)", [])
            .map_err(|e| e.to_string())?;
        Ok(())
    });
    let autocommit = repo.db.is_autocommit();
    let after_memory = memory(&repo);
    let after_disk = disk(&repo);
    drop(repo);
    assert!(result.is_err());
    assert!(
        autocommit,
        "failed COMMIT must not leave the transaction open"
    );
    assert_eq!(after_memory, before);
    assert_eq!(after_disk, before);
    assert_eq!(memory(&Repository::open(&temp.0).unwrap()), before);
}

#[test]
fn failed_save_restores_persisted_data_and_does_not_increment_revision() {
    let temp = Temp::new();
    let mut repo = Repository::open(&temp.0).unwrap();
    let before = memory(&repo);
    repo.db.execute_batch("CREATE TEMP TRIGGER fail_save BEFORE UPDATE ON library BEGIN SELECT RAISE(ABORT, 'injected save failure'); END;").unwrap();
    repo.data.collections.favorites.push("not-committed".into());
    let result = repo.save();
    let after_memory = memory(&repo);
    let after_disk = disk(&repo);
    drop(repo);
    assert!(result.unwrap_err().contains("injected save failure"));
    assert_eq!(after_disk, before);
    assert_eq!(after_memory, before);
}

fn track(id: &str) -> Track {
    serde_json::from_value(serde_json::json!({"id":id,"title":id,"fileName":format!("{id}.mp3")}))
        .unwrap()
}

#[test]
fn stale_writers_and_unversioned_writes_cannot_replace_newer_collections() {
    let temp = Temp::new();
    let expected = {
        let mut r = Repository::open(&temp.0).unwrap();
        r.data.tracks = vec![track("a"), track("b")];
        r.save().unwrap();
        r.data.revision
    };
    let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
    let results = std::thread::scope(|scope| {
        let workers: Vec<_> = ["a", "b"]
            .into_iter()
            .map(|id| {
                let barrier = barrier.clone();
                let dir = &temp.0;
                scope.spawn(move || {
                    barrier.wait();
                    let mut r = Repository::open(dir).unwrap();
                    r.save_collections(
                        Collections {
                            favorites: vec![id.into()],
                            playlists: vec![],
                        },
                        Some(expected),
                    )
                    .is_ok()
                })
            })
            .collect();
        workers
            .into_iter()
            .map(|worker| worker.join().unwrap())
            .collect::<Vec<_>>()
    });
    let mut r = Repository::open(&temp.0).unwrap();
    let snapshot = r.collections_snapshot().unwrap();
    let blind = r.save_collections(Collections::default(), None);
    let wire = serde_json::to_value(&snapshot).unwrap();
    let stored: serde_json::Value = serde_json::from_str(&disk(&r)).unwrap();
    drop(r);
    assert_eq!(results.iter().filter(|ok| **ok).count(), 1);
    assert_eq!(snapshot.revision, expected + 1);
    assert_eq!(snapshot.collections.favorites.len(), 1);
    assert!(blind.is_err());
    assert_eq!(wire["revision"], expected + 1);
    assert!(wire.get("favorites").is_some());
    assert!(
        stored["collections"].get("revision").is_none(),
        "IPC metadata must not change the stored collection shape"
    );
}

#[test]
fn snapshot_compare_and_swap_detects_an_independent_sqlite_writer() {
    let temp = Temp::new();
    let mut r = Repository::open(&temp.0).unwrap();
    let other = Connection::open(temp.0.join("library.sqlite3")).unwrap();
    let mut changed = r.data.clone();
    changed.revision += 1;
    changed.collections.favorites.push("external".into());
    other
        .execute(
            "UPDATE library SET body=?1 WHERE id=1",
            [serde_json::to_string(&changed).unwrap()],
        )
        .unwrap();
    r.data.collections.favorites.push("stale".into());
    let saved = r.save();
    let after_memory = memory(&r);
    let after_disk = disk(&r);
    drop(r);
    assert!(saved.unwrap_err().contains("Библиотека изменилась"));
    assert_eq!(after_memory, serde_json::to_string(&changed).unwrap());
    assert_eq!(after_disk, after_memory);
}

#[test]
fn a_panicking_closure_rolls_back_before_unwinding_to_its_caller() {
    let temp = Temp::new();
    let mut r = Repository::open(&temp.0).unwrap();
    let before = memory(&r);
    let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        r.transaction::<()>(|r| {
            r.data.collections.favorites.push("panic".into());
            r.save()?;
            panic!("injected panic");
        })
    }));
    let after_memory = memory(&r);
    let after_disk = disk(&r);
    let retry = r.transaction(|r| r.set("after-panic", &true));
    drop(r);
    assert!(failed.is_err());
    assert_eq!(after_memory, before);
    assert_eq!(after_disk, before);
    assert!(retry.is_ok());
}

#[test]
fn unrecoverable_save_invalidates_further_repository_operations() {
    let temp = Temp::new();
    let mut r = Repository::open(&temp.0).unwrap();
    r.db.execute("DELETE FROM library WHERE id=1", []).unwrap();
    let saved = r.save();
    let write = r.set("must-not-write", &true);
    let read = r.get::<bool>("must-not-write");
    drop(r);
    assert!(saved.is_err());
    assert!(write.is_err());
    assert!(read.is_err());
}

#[test]
fn initialization_is_idempotent_and_offline_backup_reopens_without_losing_assets() {
    let temp = Temp::new();
    let backup = Temp::new();
    let (version, before) = {
        let mut r = Repository::open(&temp.0).unwrap();
        r.data.tracks.push(track("a"));
        r.save().unwrap();
        let first = r
            .initialize_collections(Collections {
                favorites: vec!["a".into()],
                playlists: vec![],
            })
            .unwrap();
        let second = r.initialize_collections(Collections::default()).unwrap();
        assert_eq!(first.revision, second.revision);
        assert_eq!(second.collections.favorites, ["a"]);
        (second.revision, memory(&r))
    };
    fs::create_dir_all(temp.0.join("music")).unwrap();
    fs::write(temp.0.join("music/a.mp3"), b"immutable fixture").unwrap();
    // Both SQLite connections are closed before copying this disposable fixture.
    fs::copy(
        temp.0.join("library.sqlite3"),
        backup.0.join("library.sqlite3"),
    )
    .unwrap();
    fs::create_dir_all(backup.0.join("music")).unwrap();
    fs::copy(temp.0.join("music/a.mp3"), backup.0.join("music/a.mp3")).unwrap();
    let restored = {
        let r = Repository::open(&backup.0).unwrap();
        memory(&r)
    };
    assert_eq!(restored, before);
    assert_eq!(
        fs::read(backup.0.join("music/a.mp3")).unwrap(),
        b"immutable fixture"
    );
    {
        let mut r = Repository::open(&temp.0).unwrap();
        r.save_collections(Collections::default(), Some(version))
            .unwrap();
    }
    assert_eq!(memory(&Repository::open(&backup.0).unwrap()), before);
    let db = Connection::open(backup.0.join("library.sqlite3")).unwrap();
    db.execute_batch("PRAGMA user_version=2").unwrap();
    drop(db);
    let future = Repository::open(&backup.0).err().unwrap();
    assert!(future.contains("более новой"));
}

#[test]
#[ignore = "manual bounded snapshot timing on disposable fixtures"]
fn snapshot_open_save_sample() {
    for count in [100, 1_000, 10_000] {
        let temp = Temp::new();
        {
            let mut r = Repository::open(&temp.0).unwrap();
            r.data.tracks = (0..count).map(|id| track(&format!("track-{id}"))).collect();
            r.save().unwrap();
        }
        for sample in 1..=3 {
            let start = std::time::Instant::now();
            let mut r = Repository::open(&temp.0).unwrap();
            let open_us = start.elapsed().as_micros();
            let start = std::time::Instant::now();
            r.save().unwrap();
            let save_us = start.elapsed().as_micros();
            let bytes: u64 =
                r.db.query_row(
                    "SELECT length(CAST(body AS BLOB)) FROM library WHERE id=1",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            println!(
                "snapshot tracks={count} sample={sample} bytes={bytes} open_us={open_us} save_us={save_us}"
            );
        }
    }
}
