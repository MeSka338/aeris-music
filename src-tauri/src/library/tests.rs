use super::{Track, UpdateTrackMetadata, operations};
use crate::repository::{Playlist, Repository};
use std::{fs, path::PathBuf};

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let path =
            std::env::temp_dir().join(format!("aeris-library-service-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
    fn audio(&self) -> PathBuf {
        let path = self.0.join("source.m4a");
        fs::write(&path, include_bytes!("../../tests/fixtures/silence.m4a")).unwrap();
        path
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn metadata(title: &str) -> UpdateTrackMetadata {
    UpdateTrackMetadata {
        title: title.into(),
        artist: None,
        album: None,
        genre: None,
    }
}

#[test]
fn import_edit_cover_and_delete_keep_snapshot_and_immutable_assets() {
    let temp = Temp::new();
    let dir = temp.0.join("library");
    let source = temp.audio();
    let track = operations::import_track(&dir, &source).unwrap();
    let asset = dir.join("music").join(&track.file_name);
    assert_eq!(fs::read(&asset).unwrap(), fs::read(&source).unwrap());
    assert!(track.hash.is_some());
    assert_eq!(operations::get_tracks(&dir).unwrap(), vec![track.clone()]);
    assert_eq!(
        operations::import_track(&dir, &source).unwrap_err(),
        "Track already exists"
    );
    let edited = operations::update_track_metadata(&dir, &track.id, metadata("Edited")).unwrap();
    assert_eq!(edited.title, "Edited");
    assert!(edited.artist.is_none());
    let cover = temp.0.join("cover.png");
    fs::write(&cover, include_bytes!("../../tests/fixtures/cover.png")).unwrap();
    let edited = operations::update_track_cover(&dir, &track.id, &cover).unwrap();
    assert!(
        dir.join("covers")
            .join(edited.cover_file_name.unwrap())
            .is_file()
    );
    {
        let mut repo = Repository::open(&dir).unwrap();
        repo.data.collections.favorites.push(track.id.clone());
        repo.data.collections.playlists.push(Playlist {
            id: "p".into(),
            name: "Playlist".into(),
            track_ids: vec![track.id.clone()],
        });
        repo.save().unwrap();
    }
    operations::delete_track(&dir, &track.id).unwrap();
    let repo = Repository::open(&dir).unwrap();
    assert!(repo.data.tracks.is_empty());
    assert!(repo.data.collections.favorites.is_empty());
    assert!(repo.data.collections.playlists[0].track_ids.is_empty());
    assert!(
        asset.is_file(),
        "playback/sync may still reference the immutable file"
    );
}

#[test]
fn service_errors_preserve_validation_and_sync_write_lock() {
    let temp = Temp::new();
    let dir = temp.0.join("library");
    assert_eq!(
        operations::import_track(&dir, &temp.0.join("missing.mp3")).unwrap_err(),
        "File does not exist"
    );
    let unsupported = temp.0.join("source.txt");
    fs::write(&unsupported, b"not audio").unwrap();
    assert_eq!(
        operations::import_track(&dir, &unsupported).unwrap_err(),
        "Unsupported audio format"
    );
    assert_eq!(
        operations::update_track_metadata(&dir, "missing", metadata(" ")).unwrap_err(),
        "Track title cannot be empty"
    );
    assert_eq!(
        operations::delete_track(&dir, "missing").unwrap_err(),
        "Track not found"
    );
    let source = temp.audio();
    let track = operations::import_track(&dir, &source).unwrap();
    {
        Repository::open(&dir)
            .unwrap()
            .set("sync_lock", &"session")
            .unwrap();
    }
    assert!(
        operations::update_track_metadata(&dir, &track.id, metadata("blocked"))
            .unwrap_err()
            .contains("синхронизации")
    );
    assert!(
        operations::delete_track(&dir, &track.id)
            .unwrap_err()
            .contains("синхронизации")
    );
    assert_eq!(operations::get_tracks(&dir).unwrap()[0].title, track.title);
}

#[test]
fn track_ipc_shapes_and_legacy_defaults_are_unchanged() {
    let track: Track =
        serde_json::from_value(serde_json::json!({"id":"a","title":"Track","fileName":"a.mp3"}))
            .unwrap();
    assert!(track.artist.is_none());
    assert_eq!(track.duration, 0.0);
    let json = serde_json::to_value(track).unwrap();
    assert_eq!(json["fileName"], "a.mp3");
    assert!(json.get("file_name").is_none());
    assert!(json["coverFileName"].is_null());
    let dto: UpdateTrackMetadata = serde_json::from_value(
        serde_json::json!({"title":"Edit","artist":null,"album":null,"genre":null}),
    )
    .unwrap();
    assert_eq!(dto.title, "Edit");
}

#[test]
fn failed_import_commit_removes_only_the_new_owned_assets() {
    let temp = Temp::new();
    let dir = temp.0.join("library");
    let source = temp.audio();
    {
        let r = Repository::open(&dir).unwrap();
        r.db.execute_batch("CREATE TRIGGER fail_save BEFORE UPDATE ON library BEGIN SELECT RAISE(ABORT, 'injected commit failure'); END;").unwrap();
    }
    assert!(
        operations::import_track(&dir, &source)
            .unwrap_err()
            .contains("injected commit failure")
    );
    assert!(source.is_file());
    assert!(operations::get_tracks(&dir).unwrap().is_empty());
    assert_eq!(fs::read_dir(dir.join("music")).unwrap().count(), 0);
}

#[test]
fn failed_cover_commit_keeps_the_old_cover_and_discards_the_replacement() {
    let temp = Temp::new();
    let dir = temp.0.join("library");
    let track = operations::import_track(&dir, &temp.audio()).unwrap();
    let source = temp.0.join("cover.png");
    fs::write(&source, include_bytes!("../../tests/fixtures/cover.png")).unwrap();
    let saved = operations::update_track_cover(&dir, &track.id, &source).unwrap();
    let previous: Vec<_> = fs::read_dir(dir.join("covers"))
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    {
        let r = Repository::open(&dir).unwrap();
        r.db.execute_batch("CREATE TRIGGER fail_save BEFORE UPDATE ON library BEGIN SELECT RAISE(ABORT, 'injected cover failure'); END;").unwrap();
    }
    assert!(operations::update_track_cover(&dir, &track.id, &source).is_err());
    assert_eq!(operations::get_tracks(&dir).unwrap()[0], saved);
    let after: Vec<_> = fs::read_dir(dir.join("covers"))
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    assert_eq!(after, previous);
    assert!(source.is_file());
}

#[test]
fn uncertain_recovery_preserves_imported_files_for_repair_instead_of_deleting_them() {
    let temp = Temp::new();
    let dir = temp.0.join("library");
    let source = temp.audio();
    {
        let r = Repository::open(&dir).unwrap();
        // FAIL preserves earlier trigger changes: recovery cannot decode this row.
        r.db.execute_batch("CREATE TRIGGER uncertain_save BEFORE UPDATE ON library BEGIN UPDATE library SET body='invalid-json' WHERE id=1; SELECT RAISE(FAIL, 'injected uncertain write'); END;").unwrap();
    }
    let result = operations::import_track(&dir, &source);
    assert!(result.unwrap_err().contains("не удалось восстановить"));
    assert_eq!(fs::read_dir(dir.join("music")).unwrap().count(), 1);
    assert!(source.is_file());
}
