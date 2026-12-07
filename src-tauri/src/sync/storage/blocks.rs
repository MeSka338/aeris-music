use super::{asset, lookup, validate_blob};
use crate::library;
use crate::repository::{Repository, Result};
use crate::sync::model::*;
use std::{
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub const BLOCK: u64 = 4 * 1024 * 1024;
pub fn check_space(r: &Repository, blobs: &[Blob]) -> Result<()> {
    let required = blobs.iter().try_fold(16 * 1024 * 1024u64, |sum, b| {
        sum.checked_add(b.size)
            .ok_or("Слишком большой объём передачи")
    })?;
    if fs2::available_space(&r.dir).map_err(|e| e.to_string())? < required {
        return Err(format!(
            "Недостаточно места: необходимо ещё {:.1} МБ",
            required as f64 / 1048576.0
        ));
    }
    Ok(())
}
pub fn read_block(r: &Repository, b: &Blob, offset: u64) -> Result<Vec<u8>> {
    let path = lookup(r, b)?.ok_or("Исходный файл отсутствует")?;
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    if offset > b.size {
        return Err("Некорректное смещение".into());
    }
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buffer = vec![0; BLOCK.min(b.size - offset) as usize];
    f.read_exact(&mut buffer).map_err(|e| e.to_string())?;
    Ok(buffer)
}
pub(super) fn partial(r: &Repository, session: &str, b: &Blob) -> Result<PathBuf> {
    Uuid::parse_str(session).map_err(|_| "Некорректный сеанс")?;
    validate_blob(b)?;
    let dir = r.dir.join("sync-staging").join(session);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !dir
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
    {
        return Err("Временная папка находится вне приложения".into());
    }
    Ok(dir.join(format!("{}.part", b.hash)))
}
pub fn offset(r: &Repository, session: &str, b: &Blob) -> Result<u64> {
    if lookup(r, b)?.is_some() {
        return Ok(b.size);
    }
    let target = r
        .dir
        .join(&b.kind)
        .join(format!("{}.{}", b.hash, b.extension));
    if target.is_file() {
        // Force verification and rebuild both index entries, even if a path cache survived.
        r.remove(&format!("path/{}", target.display()))?;
        if asset(r, &target, &b.kind)? != *b {
            return Err("Контрольная сумма файла не совпала. Повторите передачу.".into());
        }
        return Ok(b.size);
    }
    let path = partial(r, session, b)?;
    let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    if size > b.size {
        return Err("Повреждён временный файл. Начните сравнение заново.".into());
    }
    if size == b.size {
        publish(r, &path, b)?;
    }
    Ok(size)
}

// Idempotent finalization is also used when resuming after the last block.
fn publish(r: &Repository, path: &Path, b: &Blob) -> Result<()> {
    if library::calculate_file_hash(path)? != b.hash {
        fs::remove_file(path).map_err(|e| e.to_string())?;
        return Err("Контрольная сумма файла не совпала. Повторите передачу.".into());
    }
    let folder = r.dir.join(&b.kind);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    if !folder
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(r.dir.canonicalize().map_err(|e| e.to_string())?)
    {
        return Err("Папка находится вне библиотеки".into());
    }
    let target = folder.join(format!("{}.{}", b.hash, b.extension));
    fs::rename(path, &target).map_err(|e| e.to_string())?;
    asset(r, &target, &b.kind)?;
    Ok(())
}

pub fn write_block(
    r: &Repository,
    session: &str,
    b: &Blob,
    start: u64,
    bytes: &[u8],
) -> Result<u64> {
    let expected = offset(r, session, b)?;
    if expected == b.size {
        return Ok(expected);
    }
    if start != expected
        || bytes.is_empty()
        || bytes.len() as u64 > BLOCK
        || expected + bytes.len() as u64 > b.size
    {
        return Err("Некорректный блок файла".into());
    }
    let path = partial(r, session, b)?;
    let mut f = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    f.write_all(bytes)
        .and_then(|_| f.sync_all())
        .map_err(|e| e.to_string())?;
    let next = expected + bytes.len() as u64;
    if next == b.size {
        publish(r, &path, b)?;
    }
    Ok(next)
}
