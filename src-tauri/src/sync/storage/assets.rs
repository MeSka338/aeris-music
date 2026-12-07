use super::validate_blob;
use crate::library;
use crate::repository::{Repository, Result};
use crate::sync::model::*;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Serialize, Deserialize)]
pub struct Asset {
    pub blob: Blob,
    pub path: PathBuf,
    pub modified: u64,
}
pub fn asset(r: &Repository, path: &Path, kind: &str) -> Result<Blob> {
    let canonical = path
        .canonicalize()
        .map_err(|_| "Исходный файл отсутствует".to_string())?;
    let folder = r.dir.join(kind).canonicalize().map_err(|e| e.to_string())?;
    if !folder.starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
        || !canonical.starts_with(folder)
    {
        return Err("Файл находится вне библиотеки приложения".into());
    }
    let meta = fs::metadata(path).map_err(|_| {
        format!(
            "Файл недоступен: {}",
            path.file_name().unwrap_or_default().to_string_lossy()
        )
    })?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|v| v.as_nanos() as u64)
        .unwrap_or(0);
    let key = format!("path/{}", path.display());
    if let Some(a) = r.get::<Asset>(&key)? {
        if a.modified == modified && a.blob.size == meta.len() {
            return Ok(a.blob);
        }
    }
    let blob = Blob {
        hash: library::calculate_file_hash(path)?,
        size: meta.len(),
        extension: path
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or("")
            .to_lowercase(),
        kind: kind.into(),
    };
    validate_blob(&blob)?;
    let a = Asset {
        blob: blob.clone(),
        path: path.into(),
        modified,
    };
    r.set(&format!("asset/{}", blob.hash), &a)?;
    r.set(&key, &a)?;
    Ok(blob)
}
pub fn lookup(r: &Repository, b: &Blob) -> Result<Option<PathBuf>> {
    validate_blob(b)?;
    let Some(a) = r.get::<Asset>(&format!("asset/{}", b.hash))? else {
        return Ok(None);
    };
    if a.blob != *b || !a.path.is_file() {
        return Ok(None);
    }
    let canonical = a.path.canonicalize().map_err(|e| e.to_string())?;
    let folder = r
        .dir
        .join(&b.kind)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !folder.starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
        || !canonical.starts_with(folder)
    {
        return Err("Файл находится вне библиотеки".into());
    }
    let meta = fs::metadata(&a.path).map_err(|e| e.to_string())?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|v| v.as_nanos() as u64)
        .unwrap_or(0);
    if meta.len() != b.size || modified != a.modified {
        if asset(r, &a.path, &b.kind)? != *b {
            return Ok(None);
        }
    }
    Ok(Some(a.path))
}
pub fn missing(r: &Repository, s: &Snapshot) -> Result<Vec<Blob>> {
    s.blobs()
        .into_iter()
        .filter_map(|b| match lookup(r, &b) {
            Ok(Some(_)) => None,
            Ok(None) => Some(Ok(b)),
            Err(e) => Some(Err(e)),
        })
        .collect()
}
