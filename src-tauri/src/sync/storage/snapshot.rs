use super::asset;
use crate::repository::{Repository, Result};
use crate::sync::model::*;
use std::path::Path;
use uuid::Uuid;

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
