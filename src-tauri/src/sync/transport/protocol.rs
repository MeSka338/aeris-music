use crate::sync::model::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Pairing {
    pub version: u32,
    pub device_id: String,
    pub name: String,
    pub hosts: Vec<String>,
    pub port: u16,
    pub certificate: String,
    pub fingerprint: String,
    pub secret: String,
    pub expires_at: u64,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub(super) enum Request {
    Hello {
        version: u32,
        device_id: String,
        name: String,
        secret: Option<String>,
    },
    Snapshot,
    Preview {
        hash: String,
    },
    Prepare {
        id: String,
        expected_revision: u64,
        result: Snapshot,
        client: Snapshot,
    },
    Status {
        id: String,
    },
    Progress {
        id: String,
        completed: u64,
        total: u64,
    },
    Read {
        id: String,
        blob: Blob,
        offset: u64,
    },
    Offset {
        id: String,
        blob: Blob,
    },
    Write {
        id: String,
        blob: Blob,
        offset: u64,
        bytes: String,
    },
    Apply {
        id: String,
    },
    Confirm {
        id: String,
    },
    Cancel {
        id: String,
    },
}
pub(super) fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
pub(super) fn token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}
