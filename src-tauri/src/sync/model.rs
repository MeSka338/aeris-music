use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Blob {
    pub hash: String,
    pub size: u64,
    pub extension: String,
    pub kind: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub id: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub duration: f64,
    pub audio: Blob,
    pub cover: Option<Blob>,
}
#[derive(Clone, Debug, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct List {
    pub id: String,
    pub name: String,
    pub track_ids: Vec<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub device_id: String,
    pub name: String,
    pub revision: u64,
    pub tracks: Vec<Song>,
    pub playlists: Vec<List>,
    pub favorites: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub id: String,
    pub title: String,
    pub field: String,
    pub local: serde_json::Value,
    pub remote: serde_json::Value,
    pub deletion: bool,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub side: String,
    #[serde(default)]
    pub value: Option<serde_json::Value>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub local_id: String,
    pub remote_id: String,
    pub audio_side: String,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Decisions {
    #[serde(default)]
    pub fields: BTreeMap<String, Choice>,
    #[serde(default)]
    pub matches: Vec<Match>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub local: Song,
    pub remote: Song,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub result: Snapshot,
    pub conflicts: Vec<Conflict>,
    pub candidates: Vec<Candidate>,
    pub to_local: Vec<Blob>,
    pub to_remote: Vec<Blob>,
    pub added_local: usize,
    pub added_remote: usize,
    pub changed: usize,
    pub removed: usize,
    pub collections_changed: bool,
}
impl Snapshot {
    pub fn blobs(&self) -> Vec<Blob> {
        let mut seen = BTreeSet::new();
        self.tracks
            .iter()
            .flat_map(|t| std::iter::once(t.audio.clone()).chain(t.cover.clone()))
            .filter(|b| seen.insert(b.hash.clone()))
            .collect()
    }
}
