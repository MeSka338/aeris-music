use super::model::*;
use crate::{
    library::{self, Track},
    repository::{Collections, Playlist, Repository, Result},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;
pub const BLOCK: u64 = 4 * 1024 * 1024;
#[derive(Clone, Serialize, Deserialize)]
pub struct Asset {
    pub blob: Blob,
    pub path: PathBuf,
    pub modified: u64,
}
pub fn device(r: &Repository) -> Result<(String, String)> {
    if let Some(v) = r.get("device")? {
        return Ok(v);
    }
    let name = if cfg!(target_os = "ios") {
        "iPhone".to_string()
    } else {
        std::env::var("HOSTNAME").unwrap_or("Компьютер".into())
    };
    let v = (Uuid::new_v4().to_string(), name);
    r.set("device", &v)?;
    Ok(v)
}
pub fn asset(r: &Repository, path: &Path, kind: &str) -> Result<Blob> {
    let canonical = path
        .canonicalize()
        .map_err(|_| "Исходный файл отсутствует".to_string())?;
    let folder = r.dir.join(kind).canonicalize().map_err(|e| e.to_string())?;
    if !folder.starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
        || !canonical.starts_with(folder)
    {
        return Err("Файл находится вне библиотеки приложения".into());
    }
    let meta = fs::metadata(path).map_err(|_| {
        format!(
            "Файл недоступен: {}",
            path.file_name().unwrap_or_default().to_string_lossy()
        )
    })?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|v| v.as_nanos() as u64)
        .unwrap_or(0);
    let key = format!("path/{}", path.display());
    if let Some(a) = r.get::<Asset>(&key)? {
        if a.modified == modified && a.blob.size == meta.len() {
            return Ok(a.blob);
        }
    }
    let blob = Blob {
        hash: library::calculate_file_hash(path)?,
        size: meta.len(),
        extension: path
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or("")
            .to_lowercase(),
        kind: kind.into(),
    };
    validate_blob(&blob)?;
    let a = Asset {
        blob: blob.clone(),
        path: path.into(),
        modified,
    };
    r.set(&format!("asset/{}", blob.hash), &a)?;
    r.set(&key, &a)?;
    Ok(blob)
}
pub fn snapshot(dir: &Path) -> Result<Snapshot> {
    let r = Repository::open(dir)?;
    snapshot_repo(&r)
}
pub fn snapshot_repo(r: &Repository) -> Result<Snapshot> {
    if r.get::<bool>("collections_migrated")? != Some(true) {
        return Err("Дождитесь загрузки коллекций перед синхронизацией".into());
    }
    let (device_id, name) = device(r)?;
    let mut result = Snapshot {
        device_id,
        name,
        revision: r.data.revision,
        ..Default::default()
    };
    for t in &r.data.tracks {
        let audio = asset(r, &r.dir.join("music").join(&t.file_name), "music")?;
        let cover = t
            .cover_file_name
            .as_ref()
            .map(|name| asset(r, &r.dir.join("covers").join(name), "covers"))
            .transpose()?;
        result.tracks.push(Song {
            id: r
                .data
                .identities
                .get(&t.id)
                .ok_or("Отсутствует идентификатор трека")?
                .clone(),
            aliases: vec![],
            title: t.title.clone(),
            artist: t.artist.clone(),
            album: t.album.clone(),
            genre: t.genre.clone(),
            duration: t.duration,
            audio,
            cover,
        });
    }
    result.favorites = r
        .data
        .collections
        .favorites
        .iter()
        .filter_map(|id| r.data.identities.get(id).cloned())
        .collect();
    result.playlists = r
        .data
        .collections
        .playlists
        .iter()
        .map(|p| List {
            id: p.id.clone(),
            name: p.name.clone(),
            track_ids: p
                .track_ids
                .iter()
                .filter_map(|id| r.data.identities.get(id).cloned())
                .collect(),
        })
        .collect();
    Ok(result)
}
pub fn validate_blob(b: &Blob) -> Result<()> {
    if b.hash.len() != 64
        || !b.hash.bytes().all(|c| c.is_ascii_hexdigit())
        || b.size == 0
        || !match b.kind.as_str() {
            "music" => ["mp3", "m4a", "flac", "wav", "ogg"].contains(&b.extension.as_str()),
            "covers" => ["jpg", "jpeg", "png"].contains(&b.extension.as_str()),
            _ => false,
        }
    {
        return Err("Некорректное описание файла".into());
    }
    Ok(())
}
pub fn validate_snapshot(s: &Snapshot) -> Result<()> {
    let mut ids = std::collections::BTreeSet::new();
    for t in &s.tracks {
        if !ids.insert(&t.id)
            || Uuid::parse_str(&t.id).is_err()
            || t.title.trim().is_empty()
            || !t.duration.is_finite()
            || t.duration < 0.0
        {
            return Err("Некорректная запись трека".into());
        }
        validate_blob(&t.audio)?;
        if t.audio.kind != "music" {
            return Err("Некорректный аудиофайл".into());
        }
        if let Some(c) = &t.cover {
            validate_blob(c)?;
            if c.kind != "covers" {
                return Err("Некорректная обложка".into());
            }
        }
    }
    let mut lists = std::collections::BTreeSet::new();
    for p in &s.playlists {
        if !lists.insert(&p.id)
            || p.name.trim().is_empty()
            || p.track_ids.iter().any(|id| !ids.contains(id))
        {
            return Err("Некорректный плейлист".into());
        }
    }
    if s.favorites.iter().any(|id| !ids.contains(id)) {
        return Err("Некорректное избранное".into());
    }
    Ok(())
}
pub fn lookup(r: &Repository, b: &Blob) -> Result<Option<PathBuf>> {
    validate_blob(b)?;
    let Some(a) = r.get::<Asset>(&format!("asset/{}", b.hash))? else {
        return Ok(None);
    };
    if a.blob != *b || !a.path.is_file() {
        return Ok(None);
    }
    let canonical = a.path.canonicalize().map_err(|e| e.to_string())?;
    let folder = r
        .dir
        .join(&b.kind)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !folder.starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
        || !canonical.starts_with(folder)
    {
        return Err("Файл находится вне библиотеки".into());
    }
    let meta = fs::metadata(&a.path).map_err(|e| e.to_string())?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|v| v.as_nanos() as u64)
        .unwrap_or(0);
    if meta.len() != b.size || modified != a.modified {
        if asset(r, &a.path, &b.kind)? != *b {
            return Ok(None);
        }
    }
    Ok(Some(a.path))
}
pub fn missing(r: &Repository, s: &Snapshot) -> Result<Vec<Blob>> {
    s.blobs()
        .into_iter()
        .filter_map(|b| match lookup(r, &b) {
            Ok(Some(_)) => None,
            Ok(None) => Some(Ok(b)),
            Err(e) => Some(Err(e)),
        })
        .collect()
}
pub fn check_space(r: &Repository, blobs: &[Blob]) -> Result<()> {
    let required = blobs.iter().try_fold(16 * 1024 * 1024u64, |sum, b| {
        sum.checked_add(b.size)
            .ok_or("Слишком большой объём передачи")
    })?;
    if fs2::available_space(&r.dir).map_err(|e| e.to_string())? < required {
        return Err(format!(
            "Недостаточно места: необходимо ещё {:.1} МБ",
            required as f64 / 1048576.0
        ));
    }
    Ok(())
}
pub fn read_block(r: &Repository, b: &Blob, offset: u64) -> Result<Vec<u8>> {
    let path = lookup(r, b)?.ok_or("Исходный файл отсутствует")?;
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    if offset > b.size {
        return Err("Некорректное смещение".into());
    }
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buffer = vec![0; BLOCK.min(b.size - offset) as usize];
    f.read_exact(&mut buffer).map_err(|e| e.to_string())?;
    Ok(buffer)
}
fn partial(r: &Repository, session: &str, b: &Blob) -> Result<PathBuf> {
    Uuid::parse_str(session).map_err(|_| "Некорректный сеанс")?;
    validate_blob(b)?;
    let dir = r.dir.join("sync-staging").join(session);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !dir
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
    {
        return Err("Временная папка находится вне приложения".into());
    }
    Ok(dir.join(format!("{}.part", b.hash)))
}
pub fn offset(r: &Repository, session: &str, b: &Blob) -> Result<u64> {
    if lookup(r, b)?.is_some() {
        return Ok(b.size);
    }
    let path = partial(r, session, b)?;
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if size > b.size {
        return Err("Повреждён временный файл. Начните сравнение заново.".into());
    }
    Ok(size)
}
pub fn write_block(
    r: &Repository,
    session: &str,
    b: &Blob,
    start: u64,
    bytes: &[u8],
) -> Result<u64> {
    let expected = offset(r, session, b)?;
    if expected == b.size {
        return Ok(expected);
    }
    if start != expected
        || bytes.is_empty()
        || bytes.len() as u64 > BLOCK
        || expected + bytes.len() as u64 > b.size
    {
        return Err("Некорректный блок файла".into());
    }
    let path = partial(r, session, b)?;
    let mut f = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    f.write_all(bytes)
        .and_then(|_| f.sync_all())
        .map_err(|e| e.to_string())?;
    let next = expected + bytes.len() as u64;
    if next == b.size {
        if library::calculate_file_hash(&path)? != b.hash {
            fs::remove_file(path).map_err(|e| e.to_string())?;
            return Err("Контрольная сумма файла не совпала. Повторите передачу.".into());
        }
        let folder = r.dir.join(&b.kind);
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        if !folder
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
        {
            return Err("Папка находится вне библиотеки".into());
        }
        let target = folder.join(format!("{}.{}", b.hash, b.extension));
        fs::rename(path, &target).map_err(|e| e.to_string())?;
        asset(r, &target, &b.kind)?;
    }
    Ok(next)
}
pub fn apply(r: &mut Repository, session: &str, result: &Snapshot, peer: &str) -> Result<()> {
    if r.get::<bool>(&format!("applied/{session}"))? == Some(true) {
        return Ok(());
    }
    if r.get::<String>("sync_lock")?.as_deref() != Some(session) {
        return Err("Сеанс больше не владеет библиотекой".into());
    }
    validate_snapshot(result)?;
    if !missing(r, result)?.is_empty() {
        return Err("Не все файлы переданы".into());
    }
    let old = r.data.clone();
    let mut tracks = Vec::new();
    let mut identity = BTreeMap::new();
    let mut reverse = BTreeMap::new();
    for song in &result.tracks {
        let previous = old.tracks.iter().find(|t| {
            old.identities
                .get(&t.id)
                .is_some_and(|id| id == &song.id || song.aliases.contains(id))
                || t.hash.as_deref() == Some(&song.audio.hash)
        });
        let id = previous
            .map(|t| t.id.clone())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let audio = lookup(r, &song.audio)?.ok_or("Аудиофайл отсутствует")?;
        let cover = song
            .cover
            .as_ref()
            .map(|b| lookup(r, b)?.ok_or_else(|| String::from("Обложка отсутствует")))
            .transpose()?;
        let track = Track {
            id: id.clone(),
            title: song.title.clone(),
            file_name: audio.file_name().unwrap().to_string_lossy().into(),
            hash: Some(song.audio.hash.clone()),
            artist: song.artist.clone(),
            album: song.album.clone(),
            genre: song.genre.clone(),
            duration: song.duration,
            cover_file_name: cover.map(|p| p.file_name().unwrap().to_string_lossy().into()),
        };
        identity.insert(id.clone(), song.id.clone());
        reverse.insert(song.id.clone(), id);
        tracks.push(track);
    }
    r.transaction(|r| {
        for t in &old.tracks {
            if !tracks.iter().any(|n| {
                n.id == t.id && n.file_name == t.file_name && n.cover_file_name == t.cover_file_name
            }) {
                r.archive(t, "Изменён при синхронизации")?;
            }
        }
        r.data.tracks = tracks;
        r.data.identities = identity;
        r.data.collections = Collections {
            favorites: result
                .favorites
                .iter()
                .filter_map(|id| reverse.get(id).cloned())
                .collect(),
            playlists: result
                .playlists
                .iter()
                .map(|p| Playlist {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    track_ids: p
                        .track_ids
                        .iter()
                        .filter_map(|id| reverse.get(id).cloned())
                        .collect(),
                })
                .collect(),
        };
        r.save()?;
        r.set(&format!("applied/{session}"), &true)?;
        r.set(&format!("pending-base/{peer}"), result)?;
        Ok(())
    })
}
pub fn confirm(r: &mut Repository, session: &str, peer: &str) -> Result<()> {
    r.transaction(|r| {
        if r.get::<bool>(&format!("applied/{session}"))? != Some(true) {
            return Err("Изменения ещё не применены".into());
        }
        if let Some(base) = r.get::<Snapshot>(&format!("pending-base/{peer}"))? {
            r.set(&format!("baseline/{peer}"), &base)?;
            r.remove(&format!("pending-base/{peer}"))?;
        }
        if r.get::<String>("sync_lock")?.as_deref() == Some(session) {
            r.remove("sync_lock")?;
        }
        if r.get::<serde_json::Value>("sync_journal")?
            .is_some_and(|j| j["id"] == session)
        {
            r.remove("sync_journal")?;
        }
        r.set(&format!("confirmed/{session}/{peer}"), &true)?;
        Ok(())
    })
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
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
}
