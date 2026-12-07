use super::{map, pick};
use crate::repository::Result;
use crate::sync::model::*;
use serde_json::json;
use std::collections::BTreeSet;
pub(super) fn merge(
    local: &Snapshot,
    remote: &Snapshot,
    baseline: &Snapshot,
    decisions: &Decisions,
    plan: &mut Plan,
) -> Result<()> {
    let local_tracks = map(&local.tracks, |track| &track.id);
    let remote_tracks = map(&remote.tracks, |track| &track.id);
    let base_tracks = map(&baseline.tracks, |track| &track.id);
    let keys: BTreeSet<_> = local_tracks
        .keys()
        .chain(remote_tracks.keys())
        .chain(base_tracks.keys())
        .cloned()
        .collect();
    for id in keys {
        let local_track = local_tracks.get(&id);
        let remote_track = remote_tracks.get(&id);
        let base_track = base_tracks.get(&id);
        let song = match (local_track, remote_track) {
            (None, None) => None,
            (Some(track), None) | (None, Some(track)) if base_track.is_none() => {
                Some(track.clone())
            }
            (Some(track), None) | (None, Some(track)) => {
                let values = pick(
                    format!("track/{id}/delete"),
                    &track.title,
                    "Удаление трека",
                    None,
                    json!(local_track),
                    json!(remote_track),
                    true,
                    decisions,
                    &mut plan.conflicts,
                )?;
                serde_json::from_value::<Option<Song>>(values).map_err(|e| e.to_string())?
            }
            (Some(local_track), Some(remote_track)) => {
                let mut track = local_track.clone();
                track.aliases.extend(remote_track.aliases.iter().cloned());
                track.aliases.sort();
                track.aliases.dedup();
                let local_values = json!(local_track);
                let remote_values = json!(remote_track);
                let base_values = base_track.map(|track| json!(track));
                let mut values = local_values.clone();
                for (key, label) in [
                    ("title", "Название"),
                    ("artist", "Исполнитель"),
                    ("album", "Альбом"),
                    ("genre", "Жанр"),
                    ("cover", "Обложка"),
                    ("audio", "Аудиоверсия"),
                ] {
                    let manual = decisions
                        .matches
                        .iter()
                        .find(|m| [&m.local_id, &m.remote_id].contains(&&id));
                    let value = if key == "audio" && manual.is_some() {
                        if manual.unwrap().audio_side == "local" {
                            local_values[key].clone()
                        } else {
                            remote_values[key].clone()
                        }
                    } else {
                        pick(
                            format!("track/{id}/{key}"),
                            &local_track.title,
                            label,
                            base_values.as_ref().map(|baseline| &baseline[key]),
                            local_values[key].clone(),
                            remote_values[key].clone(),
                            false,
                            decisions,
                            &mut plan.conflicts,
                        )?
                    };
                    values[key] = value;
                }
                let merged: Song = serde_json::from_value(values).map_err(|e| e.to_string())?;
                track.title = merged.title;
                track.artist = merged.artist;
                track.album = merged.album;
                track.genre = merged.genre;
                track.cover = merged.cover;
                track.audio = merged.audio;
                track.duration = if track.audio == remote_track.audio {
                    remote_track.duration
                } else {
                    local_track.duration
                };
                Some(track)
            }
        };
        if let Some(track) = song {
            if track.title.trim().is_empty() {
                return Err("Название трека не может быть пустым".into());
            }
            if local_track.is_none() {
                plan.added_local += 1;
            }
            if remote_track.is_none() {
                plan.added_remote += 1;
            }
            if local_track.is_some_and(|x| x != &track) || remote_track.is_some_and(|x| x != &track)
            {
                plan.changed += 1;
            }
            plan.result.tracks.push(track);
        } else if local_track.is_some() || remote_track.is_some() {
            plan.removed += 1;
        }
    }
    // Retain desktop order and append tracks added on the phone.
    let order: Vec<_> = remote
        .tracks
        .iter()
        .chain(local.tracks.iter())
        .map(|track| track.id.as_str())
        .collect();
    plan.result.tracks.sort_by_key(|track| {
        order
            .iter()
            .position(|values| *values == track.id)
            .unwrap_or(usize::MAX)
    });
    Ok(())
}
