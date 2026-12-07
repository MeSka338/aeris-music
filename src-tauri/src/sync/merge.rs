//! Pure, clock-independent three-way merge. No files or network access.
use super::model::*;
use crate::repository::Result;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
fn norm(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}
fn remap(s: &mut Snapshot, old: &str, new: &str) {
    for t in &mut s.tracks {
        if t.id == old {
            t.aliases.push(old.into());
            t.id = new.into();
        }
    }
    for p in &mut s.playlists {
        for id in &mut p.track_ids {
            if id == old {
                *id = new.into();
            }
        }
    }
    for id in &mut s.favorites {
        if id == old {
            *id = new.into();
        }
    }
}
fn pick(
    id: String,
    title: &str,
    field: &str,
    base: Option<&Value>,
    local: Value,
    remote: Value,
    deletion: bool,
    d: &Decisions,
    conflicts: &mut Vec<Conflict>,
) -> Result<Value> {
    if local == remote {
        return Ok(local);
    }
    if !deletion {
        if base == Some(&local) {
            return Ok(remote);
        }
        if base == Some(&remote) {
            return Ok(local);
        }
    }
    if let Some(choice) = d.fields.get(&id) {
        return match choice.side.as_str() {
            "local" => Ok(local),
            "remote" => Ok(remote),
            "custom"
                if !deletion && matches!(field, "Название" | "Исполнитель" | "Альбом" | "Жанр") =>
            {
                choice
                    .value
                    .clone()
                    .filter(|v| v.is_string() || v.is_null())
                    .ok_or("Некорректное значение".into())
            }
            _ => Err("Некорректное решение конфликта".into()),
        };
    }
    conflicts.push(Conflict {
        id,
        title: title.into(),
        field: field.into(),
        local: local.clone(),
        remote,
        deletion,
    });
    Ok(local)
}
fn map<T: Clone>(values: &[T], id: impl Fn(&T) -> &str) -> BTreeMap<String, T> {
    values
        .iter()
        .map(|t| (id(t).to_owned(), t.clone()))
        .collect()
}
pub fn plan(
    local: &Snapshot,
    remote: &Snapshot,
    base: Option<&Snapshot>,
    d: &Decisions,
) -> Result<Plan> {
    let mut l = local.clone();
    let mut r = remote.clone();
    let mut b = base.cloned().unwrap_or_default();
    // Known aliases and byte-identical imports refer to the same song.
    let mut pairs = Vec::new();
    for a in &l.tracks {
        for z in &r.tracks {
            if a.id != z.id
                && (a.audio.hash == z.audio.hash
                    || a.aliases.contains(&z.id)
                    || z.aliases.contains(&a.id)
                    || a.aliases.iter().any(|id| z.aliases.contains(id)))
            {
                pairs.push((a.id.clone(), z.id.clone()));
            }
        }
    }
    let mut matched_local = BTreeSet::new();
    let mut matched_remote = BTreeSet::new();
    for m in &d.matches {
        if !matched_local.insert(&m.local_id) || !matched_remote.insert(&m.remote_id) {
            return Err("Один трек нельзя сопоставить с несколькими записями".into());
        }
        if !l.tracks.iter().any(|t| t.id == m.local_id)
            || !r.tracks.iter().any(|t| t.id == m.remote_id)
            || !matches!(m.audio_side.as_str(), "local" | "remote")
        {
            return Err("Выбранный трек для сопоставления больше недоступен".into());
        }
        pairs.push((m.local_id.clone(), m.remote_id.clone()));
    }
    for (a, z) in pairs {
        let id = std::cmp::min(&a, &z).clone();
        remap(&mut l, &a, &id);
        remap(&mut r, &z, &id);
        remap(&mut b, &a, &id);
        remap(&mut b, &z, &id);
    }
    let lm = map(&l.tracks, |t| &t.id);
    let rm = map(&r.tracks, |t| &t.id);
    let bm = map(&b.tracks, |t| &t.id);
    let mut out = Plan::default();
    out.result.device_id = local.device_id.clone();
    out.result.name = local.name.clone();
    let keys: BTreeSet<_> = lm
        .keys()
        .chain(rm.keys())
        .chain(bm.keys())
        .cloned()
        .collect();
    for id in keys {
        let a = lm.get(&id);
        let z = rm.get(&id);
        let old = bm.get(&id);
        let song = match (a, z) {
            (None, None) => None,
            (Some(t), None) | (None, Some(t)) if old.is_none() => Some(t.clone()),
            (Some(t), None) | (None, Some(t)) => {
                let v = pick(
                    format!("track/{id}/delete"),
                    &t.title,
                    "Удаление трека",
                    None,
                    json!(a),
                    json!(z),
                    true,
                    d,
                    &mut out.conflicts,
                )?;
                serde_json::from_value::<Option<Song>>(v).map_err(|e| e.to_string())?
            }
            (Some(a), Some(z)) => {
                let mut t = a.clone();
                t.aliases.extend(z.aliases.iter().cloned());
                t.aliases.sort();
                t.aliases.dedup();
                let av = json!(a);
                let zv = json!(z);
                let bv = old.map(|t| json!(t));
                let mut v = av.clone();
                for (key, label) in [
                    ("title", "Название"),
                    ("artist", "Исполнитель"),
                    ("album", "Альбом"),
                    ("genre", "Жанр"),
                    ("cover", "Обложка"),
                    ("audio", "Аудиоверсия"),
                ] {
                    let manual = d
                        .matches
                        .iter()
                        .find(|m| [&m.local_id, &m.remote_id].contains(&&id));
                    let value = if key == "audio" && manual.is_some() {
                        if manual.unwrap().audio_side == "local" {
                            av[key].clone()
                        } else {
                            zv[key].clone()
                        }
                    } else {
                        pick(
                            format!("track/{id}/{key}"),
                            &a.title,
                            label,
                            bv.as_ref().map(|b| &b[key]),
                            av[key].clone(),
                            zv[key].clone(),
                            false,
                            d,
                            &mut out.conflicts,
                        )?
                    };
                    v[key] = value;
                }
                let merged: Song = serde_json::from_value(v).map_err(|e| e.to_string())?;
                t.title = merged.title;
                t.artist = merged.artist;
                t.album = merged.album;
                t.genre = merged.genre;
                t.cover = merged.cover;
                t.audio = merged.audio;
                t.duration = if t.audio == z.audio {
                    z.duration
                } else {
                    a.duration
                };
                Some(t)
            }
        };
        if let Some(t) = song {
            if t.title.trim().is_empty() {
                return Err("Название трека не может быть пустым".into());
            }
            if a.is_none() {
                out.added_local += 1;
            }
            if z.is_none() {
                out.added_remote += 1;
            }
            if a.is_some_and(|x| x != &t) || z.is_some_and(|x| x != &t) {
                out.changed += 1;
            }
            out.result.tracks.push(t);
        } else if a.is_some() || z.is_some() {
            out.removed += 1;
        }
    }
    // Retain desktop order and append tracks added on the phone.
    let order: Vec<_> = r
        .tracks
        .iter()
        .chain(l.tracks.iter())
        .map(|t| t.id.as_str())
        .collect();
    out.result
        .tracks
        .sort_by_key(|t| order.iter().position(|v| *v == t.id).unwrap_or(usize::MAX));
    let valid: BTreeSet<_> = out.result.tracks.iter().map(|t| t.id.clone()).collect();
    out.result.favorites = merge_members(&b.favorites, &l.favorites, &r.favorites)
        .into_iter()
        .filter(|id| valid.contains(id))
        .collect();
    let lp = map(&l.playlists, |p| &p.id);
    let rp = map(&r.playlists, |p| &p.id);
    let bp = map(&b.playlists, |p| &p.id);
    for id in lp
        .keys()
        .chain(rp.keys())
        .chain(bp.keys())
        .cloned()
        .collect::<BTreeSet<_>>()
    {
        let a = lp.get(&id);
        let z = rp.get(&id);
        let old = bp.get(&id);
        let list = match (a, z) {
            (None, None) => None,
            (Some(p), None) | (None, Some(p)) if old.is_none() => Some(p.clone()),
            (Some(p), None) | (None, Some(p)) => {
                let v = pick(
                    format!("playlist/{id}/delete"),
                    &p.name,
                    "Удаление плейлиста",
                    None,
                    json!(a),
                    json!(z),
                    true,
                    d,
                    &mut out.conflicts,
                )?;
                serde_json::from_value(v).map_err(|e| e.to_string())?
            }
            (Some(a), Some(z)) => {
                let name = pick(
                    format!("playlist/{id}/name"),
                    &a.name,
                    "Название",
                    old.map(|x| json!(x.name)).as_ref(),
                    json!(a.name),
                    json!(z.name),
                    false,
                    d,
                    &mut out.conflicts,
                )?;
                let base_ids = old.map(|p| p.track_ids.clone()).unwrap_or_default();
                let members = merge_members(&base_ids, &a.track_ids, &z.track_ids);
                let common: BTreeSet<_> = base_ids
                    .iter()
                    .filter(|v| a.track_ids.contains(v) && z.track_ids.contains(v))
                    .cloned()
                    .collect();
                let ordered = |v: &Vec<String>| {
                    v.iter()
                        .filter(|id| common.contains(*id))
                        .cloned()
                        .collect::<Vec<_>>()
                };
                let ao = ordered(&a.track_ids);
                let zo = ordered(&z.track_ids);
                let bo = ordered(&base_ids);
                let primary = if ao != zo && ao != bo && zo != bo {
                    let v = pick(
                        format!("playlist/{id}/order"),
                        &a.name,
                        "Порядок треков",
                        None,
                        json!(a.track_ids),
                        json!(z.track_ids),
                        false,
                        d,
                        &mut out.conflicts,
                    )?;
                    serde_json::from_value::<Vec<String>>(v).map_err(|e| e.to_string())?
                } else if ao != bo {
                    a.track_ids.clone()
                } else {
                    z.track_ids.clone()
                };
                let ids = merge_order(&primary, &[&a.track_ids, &z.track_ids], &members);
                Some(List {
                    id,
                    name: name
                        .as_str()
                        .ok_or("Некорректное название плейлиста")?
                        .into(),
                    track_ids: ids,
                })
            }
        };
        if let Some(mut p) = list {
            p.track_ids.retain(|id| valid.contains(id));
            out.result.playlists.push(p);
        }
    }
    let lh: BTreeSet<_> = local.blobs().into_iter().map(|b| b.hash).collect();
    let rh: BTreeSet<_> = remote.blobs().into_iter().map(|b| b.hash).collect();
    for blob in out.result.blobs() {
        if !lh.contains(&blob.hash) {
            out.to_local.push(blob.clone());
        }
        if !rh.contains(&blob.hash) {
            out.to_remote.push(blob);
        }
    }
    for a in &l.tracks {
        for z in &r.tracks {
            if a.id != z.id
                && a.audio.hash != z.audio.hash
                && norm(&a.title) == norm(&z.title)
                && norm(a.artist.as_deref().unwrap_or(""))
                    == norm(z.artist.as_deref().unwrap_or(""))
                && (a.duration - z.duration).abs() <= 3.0
            {
                out.candidates.push(Candidate {
                    local: a.clone(),
                    remote: z.clone(),
                });
            }
        }
    }
    let result_lists = map(&out.result.playlists, |p| &p.id);
    let favorites = |v: &Vec<String>| v.iter().cloned().collect::<BTreeSet<_>>();
    out.collections_changed = result_lists != lp
        || result_lists != rp
        || favorites(&out.result.favorites) != favorites(&l.favorites)
        || favorites(&out.result.favorites) != favorites(&r.favorites);
    Ok(out)
}
fn merge_order(primary: &[String], sources: &[&Vec<String>], members: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for id in primary {
        if members.contains(id) && !out.contains(id) {
            out.push(id.clone());
        }
    }
    for source in sources {
        for (i, id) in source.iter().enumerate() {
            if !members.contains(id) || out.contains(id) {
                continue;
            }
            let previous = source[..i]
                .iter()
                .rev()
                .find_map(|anchor| out.iter().position(|v| v == anchor));
            let next = source[i + 1..]
                .iter()
                .find_map(|anchor| out.iter().position(|v| v == anchor));
            let index = previous.map(|p| p + 1).or(next).unwrap_or(out.len());
            out.insert(index, id.clone());
        }
    }
    out
}
fn merge_members(base: &[String], local: &[String], remote: &[String]) -> Vec<String> {
    local
        .iter()
        .chain(remote.iter())
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .filter(|id| {
            if base.contains(id) {
                local.contains(id) && remote.contains(id)
            } else {
                local.contains(id) || remote.contains(id)
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn song(id: u128, hash: u8, title: &str) -> Song {
        Song {
            id: uuid::Uuid::from_u128(id).to_string(),
            aliases: vec![],
            title: title.into(),
            artist: Some("Artist".into()),
            album: None,
            genre: None,
            duration: 180.,
            audio: Blob {
                hash: format!("{hash:064x}"),
                size: 100,
                extension: "mp3".into(),
                kind: "music".into(),
            },
            cover: None,
        }
    }
    fn snap(tracks: Vec<Song>) -> Snapshot {
        Snapshot {
            tracks,
            ..Default::default()
        }
    }
    #[test]
    fn bidirectional_union_and_idempotence() {
        let a = song(1, 1, "A");
        let b = song(2, 2, "B");
        let p = plan(&snap(vec![a]), &snap(vec![b]), None, &Decisions::default()).unwrap();
        assert_eq!(p.result.tracks.len(), 2);
        assert_eq!((p.added_local, p.added_remote), (1, 1));
        let next = plan(&p.result, &p.result, Some(&p.result), &Decisions::default()).unwrap();
        assert!(next.to_local.is_empty() && next.to_remote.is_empty() && next.conflicts.is_empty());
        assert_eq!(next.changed, 0);
    }
    #[test]
    fn identical_bytes_different_names_are_one_track_with_a_choice() {
        let a = song(1, 1, "Location");
        let b = song(2, 1, "Carti - Location");
        let p = plan(&snap(vec![a]), &snap(vec![b]), None, &Decisions::default()).unwrap();
        assert_eq!(p.result.tracks.len(), 1);
        assert_eq!(p.conflicts.len(), 1);
        assert_eq!(p.conflicts[0].field, "Название");
        let mut d = Decisions::default();
        d.fields.insert(
            p.conflicts[0].id.clone(),
            Choice {
                side: "remote".into(),
                value: None,
            },
        );
        let p = plan(
            &snap(vec![song(1, 1, "Location")]),
            &snap(vec![song(2, 1, "Carti - Location")]),
            None,
            &d,
        )
        .unwrap();
        assert_eq!(p.result.tracks[0].title, "Carti - Location");
        assert!(p.conflicts.is_empty());
    }
    #[test]
    fn one_sided_changes_merge_but_same_field_changes_conflict() {
        let base = snap(vec![song(1, 1, "Original")]);
        let mut a = base.clone();
        a.tracks[0].title = "Edited".into();
        let mut b = base.clone();
        b.tracks[0].album = Some("Album".into());
        let p = plan(&a, &b, Some(&base), &Decisions::default()).unwrap();
        assert!(p.conflicts.is_empty());
        assert_eq!(p.result.tracks[0].title, "Edited");
        assert_eq!(p.result.tracks[0].album.as_deref(), Some("Album"));
        b.tracks[0].title = "Other edit".into();
        assert_eq!(
            plan(&a, &b, Some(&base), &Decisions::default())
                .unwrap()
                .conflicts
                .len(),
            1
        );
    }
    #[test]
    fn deletion_requires_choice_even_if_other_copy_is_unchanged() {
        let base = snap(vec![song(1, 1, "A")]);
        let a = snap(vec![]);
        let p = plan(&a, &base, Some(&base), &Decisions::default()).unwrap();
        assert_eq!(p.conflicts.len(), 1);
        assert!(p.conflicts[0].deletion);
        let mut d = Decisions::default();
        d.fields.insert(
            p.conflicts[0].id.clone(),
            Choice {
                side: "remote".into(),
                value: None,
            },
        );
        let p = plan(&a, &base, Some(&base), &d).unwrap();
        assert_eq!(p.result.tracks.len(), 1);
        assert!(p.conflicts.is_empty());
    }
    #[test]
    fn manual_matching_keeps_selected_audio_and_preserves_a_global_identity() {
        let a = snap(vec![song(1, 1, "A")]);
        let b = snap(vec![song(2, 2, "A")]);
        let mut d = Decisions::default();
        d.matches.push(Match {
            local_id: a.tracks[0].id.clone(),
            remote_id: b.tracks[0].id.clone(),
            audio_side: "remote".into(),
        });
        let p = plan(&a, &b, None, &d).unwrap();
        assert_eq!(p.result.tracks.len(), 1);
        assert_eq!(p.result.tracks[0].audio.hash, b.tracks[0].audio.hash);
        assert!(p.conflicts.is_empty());
        assert_eq!(p.result.tracks[0].id, a.tracks[0].id);
    }
    #[test]
    fn matching_cannot_silently_drop_multiple_tracks() {
        let a = snap(vec![song(1, 1, "A"), song(2, 2, "A")]);
        let b = snap(vec![song(3, 3, "A")]);
        let d = Decisions {
            matches: a
                .tracks
                .iter()
                .map(|t| Match {
                    local_id: t.id.clone(),
                    remote_id: b.tracks[0].id.clone(),
                    audio_side: "local".into(),
                })
                .collect(),
            ..Default::default()
        };
        assert!(plan(&a, &b, None, &d).is_err());
    }
    #[test]
    fn playlist_additions_merge_and_independent_reorders_conflict() {
        let mut base = snap(vec![song(1, 1, "A"), song(2, 2, "B"), song(3, 3, "C")]);
        let ids: Vec<_> = base.tracks.iter().map(|t| t.id.clone()).collect();
        base.playlists.push(List {
            id: "p".into(),
            name: "List".into(),
            track_ids: ids.clone(),
        });
        let mut a = base.clone();
        a.playlists[0].track_ids.swap(0, 1);
        let mut b = base.clone();
        b.playlists[0].track_ids.swap(1, 2);
        let p = plan(&a, &b, Some(&base), &Decisions::default()).unwrap();
        assert_eq!(p.conflicts.len(), 1);
        assert_eq!(p.conflicts[0].field, "Порядок треков");
    }
    #[test]
    fn independent_same_name_playlists_remain_separate() {
        let mut a = snap(vec![]);
        a.playlists.push(List {
            id: "a".into(),
            name: "Evening".into(),
            track_ids: vec![],
        });
        let mut b = snap(vec![]);
        b.playlists.push(List {
            id: "b".into(),
            name: "Evening".into(),
            track_ids: vec![],
        });
        assert_eq!(
            plan(&a, &b, None, &Decisions::default())
                .unwrap()
                .result
                .playlists
                .len(),
            2
        );
    }
    #[test]
    fn favorites_and_playlist_removals_compare_against_the_baseline() {
        let mut base = snap(vec![song(1, 1, "A"), song(2, 2, "B")]);
        base.favorites = vec![base.tracks[0].id.clone()];
        let mut a = base.clone();
        a.favorites.clear();
        let mut b = base.clone();
        b.favorites.push(base.tracks[1].id.clone());
        let p = plan(&a, &b, Some(&base), &Decisions::default()).unwrap();
        assert_eq!(p.result.favorites, vec![base.tracks[1].id.clone()]);
    }
    #[test]
    fn concurrent_playlist_insertions_keep_their_relative_anchors() {
        let strings = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let local = strings(&["a", "x", "b"]);
        let remote = strings(&["a", "b", "y"]);
        let members = strings(&["a", "b", "x", "y"]);
        assert_eq!(
            merge_order(&remote, &[&local, &remote], &members),
            strings(&["a", "x", "b", "y"])
        );
    }
}
