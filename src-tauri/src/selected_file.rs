use std::path::{Path, PathBuf};
use tauri_plugin_fs::FilePath;

/// Keeps access to a document-picker file alive until copying/reading completes.
pub struct SelectedFile {
    path: PathBuf,
    #[cfg(target_os = "ios")]
    access: Option<(tauri::AppHandle, FilePath)>,
}

fn resolve_path(source: &str) -> Result<(FilePath, PathBuf), String> {
    let file_path: FilePath = source.parse().map_err(|error| format!("{error}"))?;
    let path = file_path
        .clone()
        .into_path()
        .map_err(|error| error.to_string())?;
    Ok((file_path, path))
}

impl SelectedFile {
    pub fn open(_app: &tauri::AppHandle, source: &str) -> Result<Self, String> {
        let (_file_path, path) = resolve_path(source)?;
        let selected = Self {
            path,
            #[cfg(target_os = "ios")]
            access: matches!(&_file_path, FilePath::Url(_))
                .then(|| (_app.clone(), _file_path.clone())),
        };

        #[cfg(target_os = "ios")]
        if selected.access.is_some() {
            use tauri_plugin_fs::FsExt;
            // Opening the original URL starts security-scoped access. The guard
            // releases it on success and on every error path, including open failure.
            let mut options = tauri_plugin_fs::OpenOptions::new();
            options.read(true);
            _app.fs()
                .open(_file_path, options)
                .map_err(|error| format!("Не удалось открыть выбранный файл: {error}"))?;
        }

        Ok(selected)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

#[cfg(target_os = "ios")]
impl Drop for SelectedFile {
    fn drop(&mut self) {
        use tauri_plugin_fs::FsExt;
        if let Some((app, file_path)) = &self.access {
            let _ = app
                .fs()
                .stop_accessing_security_scoped_resource(file_path.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::resolve_path;
    use std::path::Path;

    #[test]
    fn document_picker_url_decodes_spaces_unicode_and_literal_percent() {
        let (_, path) = resolve_path(
            "file:///private/var/mobile/Playboi%20Carti%20-%20%D0%A2%D1%80%D0%B5%D0%BA%20%2520%23.mp3",
        ).unwrap();
        assert_eq!(
            path,
            Path::new("/private/var/mobile/Playboi Carti - Трек %20#.mp3")
        );
    }

    #[test]
    fn native_paths_preserve_literal_percent_sequences() {
        let (_, path) = resolve_path("/tmp/Track %20 #1.mp3").unwrap();
        assert_eq!(path, Path::new("/tmp/Track %20 #1.mp3"));
    }

    #[test]
    fn remote_urls_are_not_filesystem_paths() {
        assert!(resolve_path("https://example.com/track.mp3").is_err());
    }
}
