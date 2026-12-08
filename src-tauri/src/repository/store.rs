//! The only writer of library state. Files are immutable once imported; SQLite
//! commits metadata and collections together.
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
#[derive(Clone, Debug, Serialize)]
pub struct VersionedCollections {
    #[serde(flatten)]
    pub collections: Collections,
    pub revision: u64,
}

pub struct Repository {
    pub dir: PathBuf,
    pub db: Connection,
    pub data: Library,
    _guard: MutexGuard<'static, ()>,
    usable: bool,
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
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, body TEXT NOT NULL); PRAGMA user_version=1;").map_err(|e|e.to_string())?;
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
            usable: true,
        })
    }
    pub fn get<T: serde::de::DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        self.ensure_usable()?;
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
        self.ensure_usable()?;
        self.db.execute("INSERT INTO settings(key,body) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET body=excluded.body",params![key,serde_json::to_string(value).map_err(|e|e.to_string())?]).map_err(|e|e.to_string())?;
        Ok(())
    }
    pub fn remove(&self, key: &str) -> Result<()> {
        self.ensure_usable()?;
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
    fn ensure_usable(&self) -> Result<()> {
        if self.usable {
            Ok(())
        } else {
            Err("Хранилище требует повторного открытия после ошибки восстановления".into())
        }
    }
    fn reload_data(&mut self) -> Result<()> {
        self.usable = false;
        let body: String = self
            .db
            .query_row("SELECT body FROM library WHERE id=1", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        self.data = serde_json::from_str(&body).map_err(|e| e.to_string())?;
        self.usable = true;
        Ok(())
    }
    fn rollback_and_reload(&mut self) -> Result<()> {
        if !self.db.is_autocommit()
            && let Err(error) = self.db.execute_batch("ROLLBACK")
        {
            self.usable = false;
            return Err(error.to_string());
        }
        self.reload_data()
    }
    fn recovery_error(original: String, recovery: Result<()>) -> String {
        match recovery {
            Ok(()) => original,
            Err(error) => format!("{original}; не удалось восстановить хранилище: {error}"),
        }
    }
    pub fn save(&mut self) -> Result<()> {
        self.ensure_usable()?;
        let result = (|| -> Result<()> {
            let expected = self.data.revision;
            self.data.revision = expected
                .checked_add(1)
                .ok_or("Исчерпана версия библиотеки")?;
            let body = serde_json::to_string(&self.data).map_err(|e| e.to_string())?;
            let sql =
                "UPDATE library SET body=?1 WHERE id=1 AND json_extract(body,'$.revision')=?2";
            let changed = self
                .db
                .execute(sql, params![body, expected])
                .map_err(|e| e.to_string())?;
            if changed != 1 {
                return Err("Библиотека изменилась. Обновите коллекции.".into());
            }
            Ok(())
        })();
        match result {
            Ok(()) => Ok(()),
            Err(error) => Err(Self::recovery_error(error, self.reload_data())),
        }
    }
    pub fn transaction<T>(&mut self, f: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> {
        self.ensure_usable()?;
        self.db
            .execute_batch("BEGIN IMMEDIATE")
            .map_err(|e| e.to_string())?;
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(self)));
        match outcome {
            Ok(Ok(value)) => match self.db.execute_batch("COMMIT") {
                Ok(()) => Ok(value),
                Err(error) => Err(Self::recovery_error(
                    error.to_string(),
                    self.rollback_and_reload(),
                )),
            },
            Ok(Err(error)) => Err(Self::recovery_error(error, self.rollback_and_reload())),
            Err(panic) => {
                if let Err(error) = self.rollback_and_reload() {
                    eprintln!("Не удалось восстановить транзакцию после panic: {error}");
                }
                std::panic::resume_unwind(panic)
            }
        }
    }
    pub fn collections_snapshot(&self) -> Result<VersionedCollections> {
        self.ensure_usable()?;
        Ok(VersionedCollections {
            collections: self.data.collections.clone(),
            revision: self.data.revision,
        })
    }
    pub fn initialize_collections(&mut self, legacy: Collections) -> Result<VersionedCollections> {
        self.transaction(|r| {
            r.reload_data()?;
            if r.get::<bool>("collections_migrated")? != Some(true) {
                r.ensure_writable()?;
                r.set("legacy_collections_backup", &legacy)?;
                r.data.collections = legacy;
                r.save()?;
                r.set("collections_migrated", &true)?;
            }
            r.collections_snapshot()
        })
    }
    pub fn save_collections(
        &mut self,
        mut collections: Collections,
        expected_revision: Option<u64>,
    ) -> Result<VersionedCollections> {
        self.transaction(|r| {
            r.reload_data()?;
            r.ensure_writable()?;
            if expected_revision != Some(r.data.revision) {
                return Err("Библиотека изменилась. Обновите коллекции.".into());
            }
            let ids: std::collections::BTreeSet<_> =
                r.data.tracks.iter().map(|t| t.id.as_str()).collect();
            collections.favorites.retain(|id| ids.contains(id.as_str()));
            for playlist in &mut collections.playlists {
                if playlist.name.trim().is_empty() {
                    return Err("Введите название плейлиста".into());
                }
                playlist.track_ids.retain(|id| ids.contains(id.as_str()));
            }
            r.data.collections = collections;
            r.save()?;
            r.collections_snapshot()
        })
    }
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
