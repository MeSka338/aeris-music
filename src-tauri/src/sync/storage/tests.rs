use super::blocks::partial;
use super::*;
use crate::library::Track;
use crate::repository::{Repository, Result};
use crate::sync::model::*;
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;
pub struct Temp(pub PathBuf);
impl Temp {
    pub fn new() -> Self {
        let path = std::env::temp_dir().join(format!("aero-sync-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
pub fn fixture(dir: &Path, id: &str, bytes: &[u8]) -> Snapshot {
    let mut r = Repository::open(dir).unwrap();
    fs::create_dir_all(dir.join("music")).unwrap();
    let name = format!("{id}.mp3");
    fs::write(dir.join("music").join(&name), bytes).unwrap();
    r.data.tracks.push(Track {
        id: id.into(),
        title: id.into(),
        file_name: name,
        hash: None,
        artist: Some("Artist".into()),
        album: None,
        genre: None,
        duration: 180.,
        cover_file_name: None,
    });
    r.data
        .identities
        .insert(id.into(), Uuid::new_v4().to_string());
    r.set("collections_migrated", &true).unwrap();
    r.save().unwrap();
    snapshot_repo(&r).unwrap()
}

fn cancel_fixture(temp: &Temp) -> (String, crate::sync::Journal) {
    let snapshot = fixture(&temp.0, "cancel-track", b"fixture");
    let id = Uuid::new_v4().to_string();
    let journal = crate::sync::Journal {
        id: id.clone(),
        peer: crate::sync::Peer {
            id: "peer".into(),
            name: "Peer".into(),
            certificate: "".into(),
            hosts: vec![],
            port: 0,
        },
        local: snapshot.clone(),
        remote: snapshot.clone(),
        result: snapshot,
        decisions: Default::default(),
        phase: "prepared".into(),
    };
    {
        let r = Repository::open(&temp.0).unwrap();
        r.set("sync_journal", &journal).unwrap();
        r.set("sync_lock", &id).unwrap();
    }
    (id, journal)
}
#[test]
fn cancellation_is_atomic_when_removing_the_lock_fails() {
    let temp = Temp::new();
    let (id, _) = cancel_fixture(&temp);
    let mut r = Repository::open(&temp.0).unwrap();
    r.db.execute_batch("CREATE TEMP TRIGGER fail_cancel BEFORE DELETE ON settings WHEN OLD.key='sync_lock' BEGIN SELECT RAISE(ABORT, 'injected cancel failure'); END;").unwrap();
    let result = cancel(&mut r, &id, "peer");
    let journal = r.get::<crate::sync::Journal>("sync_journal").unwrap();
    let lock = r.get::<String>("sync_lock").unwrap();
    drop(r);
    assert!(result.unwrap_err().contains("injected cancel failure"));
    assert!(journal.is_some());
    assert_eq!(lock, Some(id));
}
#[test]
fn applied_marker_prevents_cancel_even_if_the_journal_phase_is_stale() {
    let temp = Temp::new();
    let (id, _) = cancel_fixture(&temp);
    let mut r = Repository::open(&temp.0).unwrap();
    r.set(&format!("applied/{id}"), &true).unwrap();
    let result = cancel(&mut r, &id, "peer");
    let journal = r.get::<crate::sync::Journal>("sync_journal").unwrap();
    let lock = r.get::<String>("sync_lock").unwrap();
    drop(r);
    assert!(result.is_err());
    assert!(journal.is_some());
    assert_eq!(lock, Some(id));
}
#[test]
fn only_the_matching_peer_can_cancel_and_orphan_locks_remain_protected() {
    let temp = Temp::new();
    let (id, _) = cancel_fixture(&temp);
    let mut r = Repository::open(&temp.0).unwrap();
    let wrong = cancel(&mut r, &id, "other");
    let retained = r
        .get::<crate::sync::Journal>("sync_journal")
        .unwrap()
        .is_some();
    let correct = cancel(&mut r, &id, "peer");
    let cleared = r.get::<String>("sync_lock").unwrap().is_none();
    r.set("sync_lock", &"orphan").unwrap();
    let orphan = cancel(&mut r, &id, "peer");
    let orphan_retained = r.get::<String>("sync_lock").unwrap();
    drop(r);
    assert!(wrong.is_err());
    assert!(retained);
    assert!(correct.is_ok());
    assert!(cleared);
    assert!(orphan.is_err());
    assert_eq!(orphan_retained.as_deref(), Some("orphan"));
}
#[test]
fn oversized_space_requirement_fails_without_installing_a_sync_lock() {
    let temp = Temp::new();
    let r = Repository::open(&temp.0).unwrap();
    let result = check_space(
        &r,
        &[Blob {
            hash: "0".repeat(64),
            size: u64::MAX,
            extension: "mp3".into(),
            kind: "music".into(),
        }],
    );
    let lock = r.get::<String>("sync_lock").unwrap();
    drop(r);
    assert!(result.unwrap_err().contains("Слишком большой"));
    assert!(lock.is_none());
}
#[test]
fn json_migration_preserves_user_metadata_and_does_not_repeat() {
    let temp = Temp::new();
    let track = Track {
        id: "legacy".into(),
        title: "Edited title".into(),
        file_name: "old.mp3".into(),
        hash: None,
        artist: Some("Artist".into()),
        album: Some("I Am Music".into()),
        genre: None,
        duration: 100.,
        cover_file_name: None,
    };
    fs::write(
        temp.0.join("library.json"),
        serde_json::to_vec(&vec![track.clone()]).unwrap(),
    )
    .unwrap();
    let id = {
        let r = Repository::open(&temp.0).unwrap();
        assert_eq!(r.data.tracks, vec![track]);
        r.data.identities["legacy"].clone()
    };
    assert!(temp.0.join("library.before-sync-migration.json").exists());
    fs::write(temp.0.join("library.json"), "invalid").unwrap();
    let r = Repository::open(&temp.0).unwrap();
    assert_eq!(r.data.identities["legacy"], id);
    assert_eq!(r.data.tracks[0].album.as_deref(), Some("I Am Music"));
}
#[test]
fn interrupted_blocks_resume_and_a_wrong_checksum_never_enters_library() {
    let source = Temp::new();
    let dest = Temp::new();
    let data = vec![42u8; BLOCK as usize + 17];
    let snapshot = fixture(&source.0, "a", &data);
    let blob = &snapshot.tracks[0].audio;
    let session = Uuid::new_v4().to_string();
    {
        let r = Repository::open(&dest.0).unwrap();
        assert_eq!(
            write_block(&r, &session, blob, 0, &data[..BLOCK as usize]).unwrap(),
            BLOCK
        );
        assert!(lookup(&r, blob).unwrap().is_none());
    }
    {
        let r = Repository::open(&dest.0).unwrap();
        assert_eq!(offset(&r, &session, blob).unwrap(), BLOCK);
        assert_eq!(
            write_block(&r, &session, blob, BLOCK, &data[BLOCK as usize..]).unwrap(),
            blob.size
        );
        assert!(lookup(&r, blob).unwrap().is_some());
    }
    let other = Temp::new();
    let r = Repository::open(&other.0).unwrap();
    let mut wrong = blob.clone();
    wrong.size = 10;
    assert!(
        write_block(&r, &session, &wrong, 0, &[1; 10])
            .unwrap_err()
            .contains("сумма")
    );
    assert_eq!(offset(&r, &session, &wrong).unwrap(), 0);
    assert!(r.data.tracks.is_empty());
}
#[test]
fn metadata_apply_is_atomic_idempotent_and_requires_complete_files() {
    let source = Temp::new();
    let dest = Temp::new();
    let snapshot = fixture(&source.0, "a", &[1; 10]);
    let blob = &snapshot.tracks[0].audio;
    let session = Uuid::new_v4().to_string();
    {
        let mut r = Repository::open(&dest.0).unwrap();
        r.set("sync_lock", &session).unwrap();
        assert!(r.ensure_writable().is_err());
        assert!(apply(&mut r, &session, &snapshot, "peer").is_err());
        write_block(&r, &session, blob, 0, &[1; 10]).unwrap();
        apply(&mut r, &session, &snapshot, "peer").unwrap();
        let revision = r.data.revision;
        apply(&mut r, &session, &snapshot, "peer").unwrap();
        assert_eq!(r.data.revision, revision);
        assert_eq!(r.data.tracks.len(), 1);
        assert!(r.get::<Snapshot>("baseline/peer").unwrap().is_none());
    }
    let mut r = Repository::open(&dest.0).unwrap();
    confirm(&mut r, &session, "peer").unwrap();
    assert!(r.get::<Snapshot>("baseline/peer").unwrap().is_some());
    assert!(r.ensure_writable().is_ok());
}
#[test]
fn rollback_does_not_publish_partial_collection_updates() {
    let temp = Temp::new();
    {
        let mut r = Repository::open(&temp.0).unwrap();
        let result: Result<()> = r.transaction(|r| {
            r.data.collections.favorites.push("bad".into());
            r.save()?;
            Err("failed".into())
        });
        assert!(result.is_err());
    }
    let r = Repository::open(&temp.0).unwrap();
    assert!(r.data.collections.favorites.is_empty());
}
#[test]
fn path_traversal_and_external_symlinks_are_rejected() {
    let temp = Temp::new();
    let outside = Temp::new();
    fs::create_dir_all(temp.0.join("music")).unwrap();
    fs::write(outside.0.join("secret.mp3"), [1; 10]).unwrap();
    std::os::unix::fs::symlink(
        outside.0.join("secret.mp3"),
        temp.0.join("music/escape.mp3"),
    )
    .unwrap();
    let r = Repository::open(&temp.0).unwrap();
    assert!(asset(&r, &temp.0.join("music/escape.mp3"), "music").is_err());
    let blob = Blob {
        hash: "../outside".into(),
        size: 10,
        extension: "mp3".into(),
        kind: "music".into(),
    };
    assert!(validate_blob(&blob).is_err());
}
#[test]
fn changed_cached_files_are_not_silently_treated_as_verified() {
    let temp = Temp::new();
    let snapshot = fixture(&temp.0, "a", &[1; 10]);
    fs::write(temp.0.join("music/a.mp3"), [2; 11]).unwrap();
    let r = Repository::open(&temp.0).unwrap();
    assert!(lookup(&r, &snapshot.tracks[0].audio).unwrap().is_none());
}
#[test]
fn full_staging_file_is_verified_and_published_on_resume() {
    let source = Temp::new();
    let dest = Temp::new();
    let data = [42; 10];
    let snapshot = fixture(&source.0, "a", &data);
    let blob = &snapshot.tracks[0].audio;
    let session = Uuid::new_v4().to_string();
    let r = Repository::open(&dest.0).unwrap();
    // Crash after the final sync_all, before publish.
    let path = partial(&r, &session, blob).unwrap();
    fs::write(&path, data).unwrap();
    assert_eq!(offset(&r, &session, blob).unwrap(), blob.size);
    assert!(!path.exists());
    assert!(lookup(&r, blob).unwrap().is_some());
    assert_eq!(offset(&r, &session, blob).unwrap(), blob.size);
}

#[test]
fn full_corrupt_staging_file_is_discarded_on_resume() {
    let source = Temp::new();
    let dest = Temp::new();
    let snapshot = fixture(&source.0, "a", &[42; 10]);
    let blob = &snapshot.tracks[0].audio;
    let session = Uuid::new_v4().to_string();
    let r = Repository::open(&dest.0).unwrap();
    fs::write(partial(&r, &session, blob).unwrap(), [0; 10]).unwrap();
    assert!(offset(&r, &session, blob).unwrap_err().contains("сумма"));
    assert!(lookup(&r, blob).unwrap().is_none());
    assert_eq!(offset(&r, &session, blob).unwrap(), 0);
}

#[test]
fn renamed_file_without_asset_index_is_recovered_on_resume() {
    let source = Temp::new();
    let dest = Temp::new();
    let snapshot = fixture(&source.0, "a", &[42; 10]);
    let blob = &snapshot.tracks[0].audio;
    let session = Uuid::new_v4().to_string();
    let r = Repository::open(&dest.0).unwrap();
    fs::create_dir_all(dest.0.join("music")).unwrap();
    // Crash after rename, before the asset index transaction.
    fs::write(
        dest.0.join("music").join(format!("{}.mp3", blob.hash)),
        [42; 10],
    )
    .unwrap();
    assert_eq!(offset(&r, &session, blob).unwrap(), blob.size);
    assert!(lookup(&r, blob).unwrap().is_some());
    // The path cache may survive while the hash index is absent or outdated.
    r.remove(&format!("asset/{}", blob.hash)).unwrap();
    assert_eq!(offset(&r, &session, blob).unwrap(), blob.size);
    assert!(lookup(&r, blob).unwrap().is_some());
}

#[test]
fn journal_phase_and_library_commit_roll_back_together() {
    let temp = Temp::new();
    let snapshot = fixture(&temp.0, "a", &[42; 10]);
    let session = Uuid::new_v4().to_string();
    let peer = crate::sync::Peer {
        id: "peer".into(),
        name: "Mac".into(),
        certificate: String::new(),
        hosts: vec![],
        port: 0,
    };
    let journal = crate::sync::Journal {
        id: session.clone(),
        peer,
        local: snapshot.clone(),
        remote: snapshot.clone(),
        decisions: Default::default(),
        result: snapshot.clone(),
        phase: "prepared".into(),
    };
    let revision;
    {
        let mut r = Repository::open(&temp.0).unwrap();
        revision = r.data.revision;
        r.set("sync_journal", &journal).unwrap();
        r.set("sync_lock", &session).unwrap();
        r.db.execute_batch("CREATE TRIGGER reject_phase BEFORE UPDATE ON settings WHEN NEW.key = 'sync_journal' BEGIN SELECT RAISE(ABORT, 'simulated journal failure'); END;").unwrap();
        assert!(apply(&mut r, &session, &snapshot, "peer").is_err());
    }
    let mut r = Repository::open(&temp.0).unwrap();
    assert_eq!(r.data.revision, revision);
    assert!(!is_applied(&r, &session).unwrap());
    assert!(r.get::<Snapshot>("pending-base/peer").unwrap().is_none());
    assert_eq!(
        r.get::<crate::sync::Journal>("sync_journal")
            .unwrap()
            .unwrap()
            .phase,
        "prepared"
    );
    r.db.execute_batch("DROP TRIGGER reject_phase").unwrap();
    apply(&mut r, &session, &snapshot, "peer").unwrap();
    assert!(is_applied(&r, &session).unwrap());
    assert_eq!(
        r.get::<crate::sync::Journal>("sync_journal")
            .unwrap()
            .unwrap()
            .phase,
        "applied"
    );
}
