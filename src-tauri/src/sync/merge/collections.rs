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
    let valid: BTreeSet<_> = plan.result.tracks.iter().map(|t| t.id.clone()).collect();
    plan.result.favorites = merge_members(&baseline.favorites, &local.favorites, &remote.favorites)
        .into_iter()
        .filter(|id| valid.contains(id))
        .collect();
    let local_lists = map(&local.playlists, |p| &p.id);
    let remote_lists = map(&remote.playlists, |p| &p.id);
    let base_lists = map(&baseline.playlists, |p| &p.id);
    for id in local_lists
        .keys()
        .chain(remote_lists.keys())
        .chain(base_lists.keys())
        .cloned()
        .collect::<BTreeSet<_>>()
    {
        let local_list = local_lists.get(&id);
        let remote_list = remote_lists.get(&id);
        let base_list = base_lists.get(&id);
        let list = match (local_list, remote_list) {
            (None, None) => None,
            (Some(p), None) | (None, Some(p)) if base_list.is_none() => Some(p.clone()),
            (Some(p), None) | (None, Some(p)) => {
                let v = pick(
                    format!("playlist/{id}/delete"),
                    &p.name,
                    "Удаление плейлиста",
                    None,
                    json!(local_list),
                    json!(remote_list),
                    true,
                    decisions,
                    &mut plan.conflicts,
                )?;
                serde_json::from_value(v).map_err(|e| e.to_string())?
            }
            (Some(local_list), Some(remote_list)) => {
                let name = pick(
                    format!("playlist/{id}/name"),
                    &local_list.name,
                    "Название",
                    base_list.map(|x| json!(x.name)).as_ref(),
                    json!(local_list.name),
                    json!(remote_list.name),
                    false,
                    decisions,
                    &mut plan.conflicts,
                )?;
                let base_ids = base_list.map(|p| p.track_ids.clone()).unwrap_or_default();
                let members =
                    merge_members(&base_ids, &local_list.track_ids, &remote_list.track_ids);
                let common: BTreeSet<_> = base_ids
                    .iter()
                    .filter(|v| {
                        local_list.track_ids.contains(v) && remote_list.track_ids.contains(v)
                    })
                    .cloned()
                    .collect();
                let ordered = |v: &Vec<String>| {
                    v.iter()
                        .filter(|id| common.contains(*id))
                        .cloned()
                        .collect::<Vec<_>>()
                };
                let local_order = ordered(&local_list.track_ids);
                let remote_order = ordered(&remote_list.track_ids);
                let base_order = ordered(&base_ids);
                let primary = if local_order != remote_order
                    && local_order != base_order
                    && remote_order != base_order
                {
                    let v = pick(
                        format!("playlist/{id}/order"),
                        &local_list.name,
                        "Порядок треков",
                        None,
                        json!(local_list.track_ids),
                        json!(remote_list.track_ids),
                        false,
                        decisions,
                        &mut plan.conflicts,
                    )?;
                    serde_json::from_value::<Vec<String>>(v).map_err(|e| e.to_string())?
                } else if local_order != base_order {
                    local_list.track_ids.clone()
                } else {
                    remote_list.track_ids.clone()
                };
                let ids = merge_order(
                    &primary,
                    &[&local_list.track_ids, &remote_list.track_ids],
                    &members,
                );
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
            plan.result.playlists.push(p);
        }
    }
    let result_lists = map(&plan.result.playlists, |p| &p.id);
    let favorites = |v: &Vec<String>| v.iter().cloned().collect::<BTreeSet<_>>();
    plan.collections_changed = result_lists != local_lists
        || result_lists != remote_lists
        || favorites(&plan.result.favorites) != favorites(&local.favorites)
        || favorites(&plan.result.favorites) != favorites(&remote.favorites);
    Ok(())
}
pub(super) fn merge_order(
    primary: &[String],
    sources: &[&Vec<String>],
    members: &[String],
) -> Vec<String> {
    let mut plan = Vec::new();
    for id in primary {
        if members.contains(id) && !plan.contains(id) {
            plan.push(id.clone());
        }
    }
    for source in sources {
        for (i, id) in source.iter().enumerate() {
            if !members.contains(id) || plan.contains(id) {
                continue;
            }
            let previous = source[..i]
                .iter()
                .rev()
                .find_map(|anchor| plan.iter().position(|v| v == anchor));
            let next = source[i + 1..]
                .iter()
                .find_map(|anchor| plan.iter().position(|v| v == anchor));
            let index = previous.map(|p| p + 1).or(next).unwrap_or(plan.len());
            plan.insert(index, id.clone());
        }
    }
    plan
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
