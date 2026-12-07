use crate::metadata::read_metadata;
use crate::repository::Repository;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub title: String,
    pub file_name: String,

    #[serde(default)]
    pub hash: Option<String>,

    #[serde(default)]
    pub artist: Option<String>,

    #[serde(default)]
    pub album: Option<String>,

    #[serde(default)]
    pub genre: Option<String>,

    #[serde(default)]
    pub duration: f64,

    #[serde(default)]
    pub cover_file_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTrackMetadata {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
}

#[tauri::command(async)]
pub fn update_track_metadata(
    app: tauri::AppHandle,
    id: String,
    metadata: UpdateTrackMetadata,
) -> Result<Track, String> {
    if metadata.title.trim().is_empty() {
        return Err("Track title cannot be empty".to_string());
    }

    let dir = get_library_dir(&app)?;
    let mut repo = Repository::open(&dir)?;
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

#[tauri::command(async)]
pub fn update_track_cover(
    app: tauri::AppHandle,
    id: String,
    source_path: String,
) -> Result<Track, String> {
    let selected = crate::selected_file::SelectedFile::open(&app, &source_path)?;
    let source = selected.path();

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

    let dir = get_library_dir(&app)?;
    let mut repo = Repository::open(&dir)?;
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

    let cover_file_name = save_cover(&dir, &cover_id, &data, &extension)?;

    repo.archive(track, "Заменена обложка")?;

    track.cover_file_name = Some(cover_file_name);

    let updated_track = track.clone();

    repo.data.tracks = tracks;
    repo.save()?;

    Ok(updated_track)
}

#[tauri::command(async)]
pub fn get_tracks(app: tauri::AppHandle) -> Result<Vec<Track>, String> {
    let dir = get_library_dir(&app)?;

    Ok(Repository::open(&dir)?.data.tracks)
}

#[tauri::command(async)]
pub fn import_track(app: tauri::AppHandle, source_path: String) -> Result<Track, String> {
    // 1. Получаем путь к оригинальному файлу
    let selected = crate::selected_file::SelectedFile::open(&app, &source_path)?;
    let source = selected.path();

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
    let dir = get_library_dir(&app)?;
    let hash = calculate_file_hash(source)?;
    let mut repo = Repository::open(&dir)?;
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

    fs::copy(source, destination).map_err(|error| error.to_string())?;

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
        (Some(data), Some(extension)) => Some(save_cover(&dir, &id, data, extension)?),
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

    // 7. Обновляем JSON
    repo.data
        .identities
        .insert(id.clone(), uuid::Uuid::new_v4().to_string());
    tracks.insert(0, track.clone());

    repo.data.tracks = tracks;
    repo.save()?;

    Ok(track)
}

pub(crate) fn get_library_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;

    fs::create_dir_all(&path).map_err(|error| error.to_string())?;

    Ok(path)
}

#[tauri::command(async)]
pub fn delete_track(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let dir = get_library_dir(&app)?;
    let mut repo = Repository::open(&dir)?;
    repo.ensure_writable()?;
    let mut tracks = repo.data.tracks.clone();

    let track = tracks
        .iter()
        .find(|track| track.id == id)
        .ok_or("Track not found".to_string())?;

    let removed = track.clone();
    tracks.retain(|track| track.id != id);
    repo.transaction(|repo| {
        repo.archive(&removed, "Удалён из медиатеки")?;
        repo.data.collections.favorites.retain(|v| v != &id);
        for playlist in &mut repo.data.collections.playlists {
            playlist.track_ids.retain(|v| v != &id);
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

fn save_cover(dir: &Path, id: &str, data: &[u8], extension: &str) -> Result<String, String> {
    let covers_dir = dir.join("covers");

    fs::create_dir_all(&covers_dir).map_err(|error| error.to_string())?;

    let file_name = format!("{}.{}", id, extension);

    let file_path = covers_dir.join(&file_name);

    fs::write(file_path, data).map_err(|error| error.to_string())?;

    Ok(file_name)
}
