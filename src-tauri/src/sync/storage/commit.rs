use super::{lookup, missing, validate_snapshot};
use crate::repository::{Repository, Result};
use crate::sync::model::*;
use crate::{
    library::Track,
    repository::{Collections, Playlist},
};
use std::collections::BTreeMap;
use uuid::Uuid;

fn mark_applied(r: &Repository, session: &str, peer: &str) -> Result<()> {
    if let Some(mut journal) = r.get::<crate::sync::Journal>("sync_journal")? {
        if journal.id != session || journal.peer.id != peer {
            return Err("Другой сеанс уже использует библиотеку".into());
        }
        journal.phase = "applied".into();
        r.set("sync_journal", &journal)?;
    }
    Ok(())
}

pub fn is_applied(r: &Repository, session: &str) -> Result<bool> {
    Ok(r.get::<bool>(&format!("applied/{session}"))? == Some(true))
}

pub fn apply(r: &mut Repository, session: &str, result: &Snapshot, peer: &str) -> Result<()> {
    if is_applied(r, session)? {
        // Repair journals written by versions that committed the phase separately.
        return mark_applied(r, session, peer);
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
        mark_applied(r, session, peer)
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

/// Cancellation checks and removal of journal/lock are one SQLite transaction.
pub fn cancel(r: &mut Repository, session: &str, peer: &str) -> Result<()> {
    r.transaction(|r| {
        if is_applied(r, session)? {
            return Err("Изменения уже применены. Продолжите подтверждение.".into());
        }
        let lock = r.get::<String>("sync_lock")?;
        let pending = r.get::<crate::sync::Journal>("sync_journal")?;
        if let Some(journal) = pending {
            if journal.id != session || journal.peer.id != peer {
                return Err("Другой сеанс уже использует библиотеку".into());
            }
            if journal.phase == "applied" {
                return Err("Изменения уже применены. Продолжите подтверждение.".into());
            }
            if lock.as_deref().is_some_and(|id| id != session) {
                return Err("Другой сеанс уже использует библиотеку".into());
            }
            r.remove("sync_journal")?;
            if lock.as_deref() == Some(session) {
                r.remove("sync_lock")?;
            }
        } else if lock.is_some() {
            return Err(
                "Сохранена блокировка без журнала. Необходимо восстановление сеанса.".into(),
            );
        }
        Ok(())
    })
}
