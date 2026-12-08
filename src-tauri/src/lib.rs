#[cfg(mobile)]
use tauri::Manager;
mod blocking;
mod downloader;
mod library;
mod metadata;
#[cfg(target_os = "ios")]
mod native_audio;
#[cfg(all(test, not(target_os = "ios")))]
#[path = "native_audio/contract.rs"]
mod native_audio_contract;
mod repository;
mod selected_file;
mod sync;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(sync::SyncService::default())
        .on_window_event(|window, event| {
            #[cfg(mobile)]
            if matches!(event, tauri::WindowEvent::Suspended) {
                sync::suspend(window.app_handle());
            }
            #[cfg(desktop)]
            let _ = (window, event);
        });
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    builder
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "ios")]
            native_audio::native_audio,
            repository::initialize_collections,
            repository::get_collections,
            repository::save_collections,
            sync::sync_get_state,
            sync::sync_preview_cover,
            sync::sync_get_comparison,
            sync::sync_pause,
            sync::sync_get_peers,
            sync::sync_prepare,
            sync::sync_connect,
            sync::sync_decide,
            sync::sync_start,
            sync::sync_cancel,
            sync::sync_resume,
            sync::sync_forget,
            library::get_tracks,
            library::import_track,
            library::delete_track,
            library::update_track_metadata,
            library::update_track_cover,
            downloader::download_youtube,
            downloader::save_youtube_track,
            downloader::discard_youtube_download,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
