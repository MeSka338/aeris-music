use std::{
    fs::{File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
};

/// Own only files created by this operation until its metadata commit succeeds.
#[derive(Default)]
pub(super) struct PendingAssets {
    created: Vec<PathBuf>,
}
impl PendingAssets {
    fn create(&mut self, path: &Path) -> Result<File, String> {
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map_err(|e| e.to_string())?;
        self.created.push(path.to_path_buf());
        Ok(file)
    }
    pub(super) fn copy(&mut self, source: &Path, destination: &Path) -> Result<(), String> {
        let mut source = File::open(source).map_err(|e| e.to_string())?;
        let mut destination = self.create(destination)?;
        destination
            .set_permissions(source.metadata().map_err(|e| e.to_string())?.permissions())
            .map_err(|e| e.to_string())?;
        io::copy(&mut source, &mut destination).map_err(|e| e.to_string())?;
        Ok(())
    }
    pub(super) fn write(&mut self, path: &Path, bytes: &[u8]) -> Result<(), String> {
        self.create(path)?
            .write_all(bytes)
            .map_err(|e| e.to_string())
    }
    pub(super) fn keep(mut self) {
        self.created.clear();
    }
}
impl Drop for PendingAssets {
    fn drop(&mut self) {
        for path in &self.created {
            if let Err(error) = std::fs::remove_file(path)
                && error.kind() != io::ErrorKind::NotFound
            {
                eprintln!(
                    "Не удалось удалить незавершённый импорт {}: {error}",
                    path.display()
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Temp(PathBuf);
    impl Temp {
        fn new() -> Self {
            let path =
                std::env::temp_dir().join(format!("aeris-pending-assets-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    #[test]
    fn uncommitted_copies_are_removed_but_sources_and_committed_files_survive() {
        let temp = Temp::new();
        let source = temp.0.join("source");
        let destination = temp.0.join("destination");
        std::fs::write(&source, b"original").unwrap();
        {
            let mut assets = PendingAssets::default();
            assets.copy(&source, &destination).unwrap();
        }
        assert!(source.is_file());
        assert!(!destination.exists());
        let mut assets = PendingAssets::default();
        assets.write(&destination, b"committed").unwrap();
        assets.keep();
        assert_eq!(std::fs::read(destination).unwrap(), b"committed");
    }
    #[test]
    fn name_collision_never_overwrites_or_deletes_an_existing_asset() {
        let temp = Temp::new();
        let path = temp.0.join("existing");
        std::fs::write(&path, b"keep").unwrap();
        {
            let mut assets = PendingAssets::default();
            assert!(assets.write(&path, b"replace").is_err());
        }
        assert_eq!(std::fs::read(path).unwrap(), b"keep");
    }
    #[cfg(unix)]
    #[test]
    fn copy_read_failure_removes_its_partial_destination() {
        let temp = Temp::new();
        let destination = temp.0.join("partial");
        {
            let mut assets = PendingAssets::default();
            assert!(assets.copy(&temp.0, &destination).is_err());
        }
        assert!(!destination.exists());
    }

    #[cfg(unix)]
    #[test]
    fn copying_preserves_source_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let temp = Temp::new();
        let source = temp.0.join("private");
        let destination = temp.0.join("copy");
        std::fs::write(&source, b"private fixture").unwrap();
        std::fs::set_permissions(&source, std::fs::Permissions::from_mode(0o600)).unwrap();
        let mut assets = PendingAssets::default();
        assets.copy(&source, &destination).unwrap();
        assets.keep();
        assert_eq!(
            std::fs::metadata(destination).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}
