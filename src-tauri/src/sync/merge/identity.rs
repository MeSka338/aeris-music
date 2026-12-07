use crate::repository::Result;
use crate::sync::model::*;
use std::collections::BTreeSet;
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
pub(super) fn reconcile(
    local: &Snapshot,
    remote: &Snapshot,
    base: Option<&Snapshot>,
    d: &Decisions,
) -> Result<(Snapshot, Snapshot, Snapshot)> {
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
    Ok((l, r, b))
}
