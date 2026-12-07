use super::collections::merge_order;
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
