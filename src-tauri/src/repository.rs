mod store;
use store::VersionedCollections;
pub use store::{Collections, Playlist, Repository, Result};

#[tauri::command]
pub async fn initialize_collections(
    app: tauri::AppHandle,
    legacy: Collections,
) -> Result<VersionedCollections> {
    crate::blocking::run(move || {
        let mut r = Repository::open(&crate::library::get_library_dir(&app)?)?;
        r.initialize_collections(legacy)
    })
    .await
}
#[tauri::command]
pub async fn save_collections(
    app: tauri::AppHandle,
    collections: Collections,
    expected_revision: Option<u64>,
) -> Result<VersionedCollections> {
    crate::blocking::run(move || {
        let mut r = Repository::open(&crate::library::get_library_dir(&app)?)?;
        r.save_collections(collections, expected_revision)
    })
    .await
}
#[tauri::command]
pub async fn get_collections(app: tauri::AppHandle) -> Result<VersionedCollections> {
    crate::blocking::run(move || {
        Repository::open(&crate::library::get_library_dir(&app)?)?.collections_snapshot()
    })
    .await
}
