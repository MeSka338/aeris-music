mod assets;
pub(crate) mod operations;
mod types;
pub(crate) use operations::calculate_file_hash;
use std::{fs, path::PathBuf};
use tauri::Manager;
pub use types::{Track, UpdateTrackMetadata};

#[tauri::command]
pub async fn update_track_metadata(
    app: tauri::AppHandle,
    id: String,
    metadata: UpdateTrackMetadata,
) -> Result<Track, String> {
    crate::blocking::run(move || {
        operations::update_track_metadata(&get_library_dir(&app)?, &id, metadata)
    })
    .await
}

#[tauri::command]
pub async fn update_track_cover(
    app: tauri::AppHandle,
    id: String,
    source_path: String,
) -> Result<Track, String> {
    crate::blocking::run(move || {
        let selected = crate::selected_file::SelectedFile::open(&app, &source_path)?;
        operations::update_track_cover(&get_library_dir(&app)?, &id, selected.path())
    })
    .await
}

#[tauri::command]
pub async fn get_tracks(app: tauri::AppHandle) -> Result<Vec<Track>, String> {
    crate::blocking::run(move || operations::get_tracks(&get_library_dir(&app)?)).await
}

#[tauri::command]
pub async fn import_track(app: tauri::AppHandle, source_path: String) -> Result<Track, String> {
    crate::blocking::run(move || import_selected(&app, &source_path)).await
}

// Used from the downloader's existing blocking worker, without nesting executors.
pub(crate) fn import_selected(app: &tauri::AppHandle, source_path: &str) -> Result<Track, String> {
    let selected = crate::selected_file::SelectedFile::open(app, source_path)?;
    operations::import_track(&get_library_dir(app)?, selected.path())
}

#[tauri::command]
pub async fn delete_track(app: tauri::AppHandle, id: String) -> Result<(), String> {
    crate::blocking::run(move || operations::delete_track(&get_library_dir(&app)?, &id)).await
}

pub(crate) fn get_library_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    fs::create_dir_all(&path).map_err(|error| error.to_string())?;
    Ok(path)
}

#[cfg(test)]
mod tests;
