//! Pure, clock-independent three-way merge. No files or network access.
mod collections;
mod identity;
mod tracks;
use crate::repository::Result;
use crate::sync::model::*;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
fn norm(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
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
    let (l, r, b) = identity::reconcile(local, remote, base, d)?;
    let mut out = Plan::default();
    out.result.device_id = local.device_id.clone();
    out.result.name = local.name.clone();
    tracks::merge(&l, &r, &b, d, &mut out)?;
    collections::merge(&l, &r, &b, d, &mut out)?;
    summarize(local, remote, &l, &r, &mut out);
    Ok(out)
}

fn summarize(local: &Snapshot, remote: &Snapshot, l: &Snapshot, r: &Snapshot, out: &mut Plan) {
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
}

#[cfg(test)]
mod tests;
