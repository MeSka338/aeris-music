//! The only writer of library state. Files are immutable once imported; SQLite
//! commits metadata/collections together and keeps recovery records for removals.
use crate::library::Track;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::Duration,
};
use uuid::Uuid;

static ACCESS: Mutex<()> = Mutex::new(());
pub type Result<T> = std::result::Result<T, String>;
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub track_ids: Vec<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Collections {
    pub favorites: Vec<String>,
    pub playlists: Vec<Playlist>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub tracks: Vec<Track>,
    pub collections: Collections,
    pub identities: BTreeMap<String, String>,
    pub revision: u64,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recovery {
    pub id: String,
    pub track: Track,
    pub sync_id: String,
    pub reason: String,
}
pub struct Repository {
    pub dir: PathBuf,
    pub db: Connection,
    pub data: Library,
    _guard: MutexGuard<'static, ()>,
}
impl Repository {
    pub fn open(dir: &Path) -> Result<Self> {
        let guard = ACCESS.lock().map_err(|_| "Хранилище недоступно")?;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let db = Connection::open(dir.join("library.sqlite3")).map_err(|e| e.to_string())?;
        let schema: u32 = db
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        if schema > 1 {
            return Err(
                "Библиотека создана более новой версией приложения. Обновите приложение.".into(),
            );
        }
        db.busy_timeout(Duration::from_secs(5))
            .map_err(|e| e.to_string())?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS recovery(id TEXT PRIMARY KEY, body TEXT NOT NULL); PRAGMA user_version=1;").map_err(|e|e.to_string())?;
        let body: Option<String> = db
            .query_row("SELECT body FROM library WHERE id=1", [], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        let data = if let Some(body) = body {
            serde_json::from_str(&body).map_err(|e| format!("Повреждено хранилище: {e}"))?
        } else {
            let old = dir.join("library.json");
            let tracks: Vec<Track> = if old.exists() {
                let body = fs::read(&old).map_err(|e| e.to_string())?;
                let tracks = serde_json::from_slice(&body)
                    .map_err(|e| format!("Не удалось перенести библиотеку: {e}"))?;
                let backup = dir.join("library.before-sync-migration.json");
                if !backup.exists() {
                    fs::write(&backup, &body).map_err(|e| e.to_string())?;
                }
                tracks
            } else {
                Vec::new()
            };
            let identities = tracks
                .iter()
                .map(|t| (t.id.clone(), Uuid::new_v4().to_string()))
                .collect();
            let data = Library {
                tracks,
                identities,
                ..Default::default()
            };
            db.execute(
                "INSERT INTO library(id,body) VALUES(1,?1)",
                [serde_json::to_string(&data).map_err(|e| e.to_string())?],
            )
            .map_err(|e| e.to_string())?;
            data
        };
        Ok(Self {
            dir: dir.to_path_buf(),
            db,
            data,
            _guard: guard,
        })
    }
    pub fn get<T: serde::de::DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        let v: Option<String> = self
            .db
            .query_row("SELECT body FROM settings WHERE key=?1", [key], |r| {
                r.get(0)
            })
            .optional()
            .map_err(|e| e.to_string())?;
        v.map(|v| serde_json::from_str(&v).map_err(|e| e.to_string()))
            .transpose()
    }
    pub fn set<T: Serialize>(&self, key: &str, value: &T) -> Result<()> {
        self.db.execute("INSERT INTO settings(key,body) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET body=excluded.body",params![key,serde_json::to_string(value).map_err(|e|e.to_string())?]).map_err(|e|e.to_string())?;
        Ok(())
    }
    pub fn remove(&self, key: &str) -> Result<()> {
        self.db
            .execute("DELETE FROM settings WHERE key=?1", [key])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn ensure_writable(&self) -> Result<()> {
        if self.get::<String>("sync_lock")?.is_some() {
            Err("Коллекция участвует в синхронизации. Продолжите или отмените сеанс перед изменением музыки.".into())
        } else {
            Ok(())
        }
    }
    pub fn save(&mut self) -> Result<()> {
        self.data.revision += 1;
        self.db
            .execute(
                "UPDATE library SET body=?1 WHERE id=1",
                [serde_json::to_string(&self.data).map_err(|e| e.to_string())?],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn archive(&self, track: &Track, reason: &str) -> Result<()> {
        let recovery = Recovery {
            id: Uuid::new_v4().to_string(),
            track: track.clone(),
            sync_id: self
                .data
                .identities
                .get(&track.id)
                .cloned()
                .unwrap_or_default(),
            reason: reason.into(),
        };
        self.db
            .execute(
                "INSERT INTO recovery(id,body) VALUES(?1,?2)",
                params![
                    recovery.id,
                    serde_json::to_string(&recovery).map_err(|e| e.to_string())?
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn transaction<T>(&mut self, f: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> {
        self.db
            .execute_batch("BEGIN IMMEDIATE")
            .map_err(|e| e.to_string())?;
        match f(self) {
            Ok(v) => {
                self.db.execute_batch("COMMIT").map_err(|e| e.to_string())?;
                Ok(v)
            }
            Err(e) => {
                let _ = self.db.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }
}
#[tauri::command(async)]
pub fn initialize_collections(app: tauri::AppHandle, legacy: Collections) -> Result<Collections> {
    let dir = crate::library::get_library_dir(&app)?;
    let mut r = Repository::open(&dir)?;
    if r.get::<bool>("collections_migrated")? != Some(true) {
        r.transaction(|r| {
            r.ensure_writable()?;
            r.set("legacy_collections_backup", &legacy)?;
            r.data.collections = legacy;
            r.save()?;
            r.set("collections_migrated", &true)
        })?;
    }
    Ok(r.data.collections)
}
#[tauri::command(async)]
pub fn save_collections(
    app: tauri::AppHandle,
    collections: Collections,
    expected_revision: Option<u64>,
) -> Result<Collections> {
    let dir = crate::library::get_library_dir(&app)?;
    let mut r = Repository::open(&dir)?;
    r.ensure_writable()?;
    if expected_revision.is_some_and(|v| v != r.data.revision) {
        return Err("Библиотека изменилась. Обновите коллекции.".into());
    }
    let ids: std::collections::BTreeSet<_> = r.data.tracks.iter().map(|t| t.id.clone()).collect();
    let mut c = collections;
    c.favorites.retain(|id| ids.contains(id));
    for p in &mut c.playlists {
        if p.name.trim().is_empty() {
            return Err("Введите название плейлиста".into());
        }
        p.track_ids.retain(|id| ids.contains(id));
    }
    r.data.collections = c;
    r.save()?;
    Ok(r.data.collections)
}
#[tauri::command(async)]
pub fn get_collections(app: tauri::AppHandle) -> Result<Collections> {
    let r = Repository::open(&crate::library::get_library_dir(&app)?)?;
    Ok(r.data.collections)
}
#[tauri::command(async)]
pub fn get_recovery(app: tauri::AppHandle) -> Result<Vec<Recovery>> {
    let r = Repository::open(&crate::library::get_library_dir(&app)?)?;
    let mut q =
        r.db.prepare("SELECT body FROM recovery ORDER BY rowid DESC")
            .map_err(|e| e.to_string())?;
    q.query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .map(|v| serde_json::from_str(&v.map_err(|e| e.to_string())?).map_err(|e| e.to_string()))
        .collect()
}
#[tauri::command(async)]
pub fn restore_track(app: tauri::AppHandle, recovery_id: String) -> Result<()> {
    let mut r = Repository::open(&crate::library::get_library_dir(&app)?)?;
    r.ensure_writable()?;
    let body: String =
        r.db.query_row(
            "SELECT body FROM recovery WHERE id=?1",
            [&recovery_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    let recovery: Recovery = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    if !r
        .dir
        .join("music")
        .join(&recovery.track.file_name)
        .is_file()
    {
        return Err("Исходный файл отсутствует".into());
    }
    r.transaction(|r| {
        let current = r
            .data
            .tracks
            .iter()
            .find(|t| t.id == recovery.track.id)
            .cloned();
        if let Some(track) = current {
            r.archive(&track, "Заменён при восстановлении")?;
        }
        r.data.tracks.retain(|t| t.id != recovery.track.id);
        let sync_id = r
            .data
            .identities
            .get(&recovery.track.id)
            .cloned()
            .unwrap_or(recovery.sync_id);
        r.data.identities.insert(recovery.track.id.clone(), sync_id);
        r.data.tracks.insert(0, recovery.track);
        r.save()?;
        r.db.execute("DELETE FROM recovery WHERE id=?1", [recovery_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}
