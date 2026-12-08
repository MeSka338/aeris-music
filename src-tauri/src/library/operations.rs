use super::{Track, UpdateTrackMetadata, assets::PendingAssets};
use crate::{metadata::read_metadata, repository::Repository};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

pub(crate) fn update_track_metadata(
    dir: &Path,
    id: &str,
    metadata: UpdateTrackMetadata,
) -> Result<Track, String> {
    if metadata.title.trim().is_empty() {
        return Err("Track title cannot be empty".to_string());
    }

    let mut repo = Repository::open(dir)?;
    repo.ensure_writable()?;
    let mut tracks = repo.data.tracks.clone();

    let track = tracks
        .iter_mut()
        .find(|track| track.id == id)
        .ok_or("Track not found".to_string())?;

    track.title = metadata.title;
    track.artist = metadata.artist;
    track.album = metadata.album;
    track.genre = metadata.genre;

    let updated_track = track.clone();

    repo.data.tracks = tracks;
    repo.save()?;

    Ok(updated_track)
}

pub(crate) fn update_track_cover(dir: &Path, id: &str, source: &Path) -> Result<Track, String> {
    if !source.is_file() {
        return Err("Image does not exist".to_string());
    }

    let extension = source
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_lowercase();

    if !["jpg", "jpeg", "png"].contains(&extension.as_str()) {
        return Err("Unsupported image format".to_string());
    }

    let mut repo = Repository::open(dir)?;
    repo.ensure_writable()?;
    let mut tracks = repo.data.tracks.clone();

    let track = tracks
        .iter_mut()
        .find(|track| track.id == id)
        .ok_or("Track not found".to_string())?;

    let data = fs::read(source).map_err(|error| error.to_string())?;

    let cover_id = format!(
        "{}-{}",
        id,
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|error| error.to_string())?
            .as_nanos()
    );

    let mut assets = PendingAssets::default();
    let cover_file_name = save_cover(&mut assets, dir, &cover_id, &data, &extension)?;

    track.cover_file_name = Some(cover_file_name);

    let updated_track = track.clone();

    repo.data.tracks = tracks;
    if let Err(error) = repo.save() {
        // A recovery failure leaves the staged snapshot in memory. Preserve the
        // file if it is referenced or durability could not be established.
        if repo
            .data
            .tracks
            .iter()
            .any(|track| track.cover_file_name == updated_track.cover_file_name)
        {
            assets.keep();
        }
        return Err(error);
    }
    assets.keep();

    Ok(updated_track)
}

pub(crate) fn get_tracks(dir: &Path) -> Result<Vec<Track>, String> {
    Ok(Repository::open(dir)?.data.tracks)
}

pub(crate) fn import_track(dir: &Path, source: &Path) -> Result<Track, String> {
    // 1. Получаем путь к оригинальному файлу

    if !source.is_file() {
        return Err("File does not exist".to_string());
    }

    // 2. Проверяем расширение
    let extension = source
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_lowercase();

    if !["mp3", "wav", "flac", "m4a", "ogg"].contains(&extension.as_str()) {
        return Err("Unsupported audio format".to_string());
    }

    // 3. Получаем папку приложения
    let hash = calculate_file_hash(source)?;
    let mut repo = Repository::open(dir)?;
    repo.ensure_writable()?;
    let mut tracks = repo.data.tracks.clone();

    let is_duplicate = tracks
        .iter()
        .any(|track| track.hash.as_ref() == Some(&hash));

    if is_duplicate {
        return Err("Track already exists".to_string());
    }

    let metadata = read_metadata(source)?;

    let music_dir = dir.join("music");

    fs::create_dir_all(&music_dir).map_err(|error| error.to_string())?;

    // 4. Создаём уникальный идентификатор
    let id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos()
        .to_string();

    // 5. Копируем аудиофайл
    let file_name = format!("{}.{}", id, extension);
    let destination = music_dir.join(&file_name);

    let mut assets = PendingAssets::default();
    assets.copy(source, &destination)?;

    // 6. Создаём объект трека
    let title = source
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("Unknown Track")
        .to_string();

    let cover_file_name = match (
        metadata.cover.as_deref(),
        metadata.cover_extension.as_deref(),
    ) {
        (Some(data), Some(extension)) => Some(save_cover(&mut assets, dir, &id, data, extension)?),
        _ => None,
    };

    let track = Track {
        id: id.clone(),
        title: metadata.title.unwrap_or(title),
        file_name,
        hash: Some(hash),
        artist: metadata.artist,
        album: metadata.album,
        genre: metadata.genre,
        duration: metadata.duration,
        cover_file_name,
    };

    // Commit the library snapshot
    repo.data
        .identities
        .insert(id.clone(), uuid::Uuid::new_v4().to_string());
    tracks.insert(0, track.clone());

    repo.data.tracks = tracks;
    if let Err(error) = repo.save() {
        if repo
            .data
            .tracks
            .iter()
            .any(|saved| saved.file_name == track.file_name)
        {
            assets.keep();
        }
        return Err(error);
    }
    assets.keep();

    Ok(track)
}

pub(crate) fn delete_track(dir: &Path, id: &str) -> Result<(), String> {
    let mut repo = Repository::open(dir)?;
    repo.ensure_writable()?;
    let mut tracks = repo.data.tracks.clone();

    if !tracks.iter().any(|track| track.id == id) {
        return Err("Track not found".into());
    }
    tracks.retain(|track| track.id != id);
    repo.transaction(|repo| {
        repo.data.collections.favorites.retain(|v| v != id);
        for playlist in &mut repo.data.collections.playlists {
            playlist.track_ids.retain(|v| v != id);
        }
        repo.data.tracks = tracks;
        repo.save()
    })?;

    Ok(())
}

pub(crate) fn calculate_file_hash(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|error| error.to_string())?;

    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 8192];

    loop {
        let bytes_read = file.read(&mut buffer).map_err(|error| error.to_string())?;

        if bytes_read == 0 {
            break;
        }

        hasher.update(&buffer[..bytes_read]);
    }

    let hash = hasher.finalize();

    Ok(hash.iter().map(|byte| format!("{:02x}", byte)).collect())
}

fn save_cover(
    assets: &mut PendingAssets,
    dir: &Path,
    id: &str,
    data: &[u8],
    extension: &str,
) -> Result<String, String> {
    let covers_dir = dir.join("covers");

    fs::create_dir_all(&covers_dir).map_err(|error| error.to_string())?;

    let file_name = format!("{}.{}", id, extension);

    let file_path = covers_dir.join(&file_name);

    assets.write(&file_path, data)?;

    Ok(file_name)
}
