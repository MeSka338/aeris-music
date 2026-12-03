use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::MimeType;
use lofty::probe::Probe;
use lofty::tag::Accessor;
use std::path::Path;

#[derive(Debug)]
pub struct TrackMetadata {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub cover: Option<Vec<u8>>,
    pub cover_extension: Option<String>,
    pub duration: f64,
}

pub fn read_metadata(path: &Path) -> Result<TrackMetadata, String> {
    let tagged_file = Probe::open(path)
        .map_err(|error| error.to_string())?
        .read()
        .map_err(|error| error.to_string())?;

    let duration = tagged_file.properties().duration().as_secs_f64();

    let tag = tagged_file
        .primary_tag()
        .or_else(|| tagged_file.first_tag());

    let cover = tag
        .and_then(|t| t.pictures().first())
        .map(|picture| picture.data().to_vec());

    let cover_extension = tag
        .and_then(|t| t.pictures().first())
        .and_then(|picture| picture.mime_type())
        .and_then(|mime| match mime {
            MimeType::Jpeg => Some("jpg".to_string()),
            MimeType::Png => Some("png".to_string()),
            _ => None,
        });

    Ok(TrackMetadata {
        title: tag.and_then(|t| t.title()).map(|v| v.into_owned()),
        artist: tag.and_then(|t| t.artist()).map(|v| v.into_owned()),
        album: tag.and_then(|t| t.album()).map(|v| v.into_owned()),
        genre: tag.and_then(|t| t.genre()).map(|v| v.into_owned()),
        cover,
        cover_extension,
        duration,
    })
}

pub fn write_metadata(
    path: &Path,
    metadata: &crate::library::UpdateTrackMetadata,
    cover_path: Option<&Path>,
) -> Result<(), String> {
    use lofty::{
        config::WriteOptions,
        picture::{Picture, PictureType},
        tag::{ItemKey, Tag},
    };
    let mut file = Probe::open(path)
        .map_err(|e| e.to_string())?
        .read()
        .map_err(|e| e.to_string())?;
    if file.primary_tag().is_none() {
        file.insert_tag(Tag::new(file.primary_tag_type()));
    }
    let tag = file
        .primary_tag_mut()
        .ok_or("Не удалось записать метаданные")?;
    tag.set_title(metadata.title.trim().to_string());
    for (key, value) in [
        (ItemKey::TrackArtist, &metadata.artist),
        (ItemKey::AlbumTitle, &metadata.album),
        (ItemKey::Genre, &metadata.genre),
    ] {
        tag.remove_key(key.clone());
        if let Some(value) = value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
            tag.insert_text(key, value.to_string());
        }
    }
    if let Some(path) = cover_path {
        let mut reader =
            std::io::BufReader::new(std::fs::File::open(path).map_err(|e| e.to_string())?);
        let mut picture = Picture::from_reader(&mut reader).map_err(|e| e.to_string())?;
        picture.set_pic_type(PictureType::CoverFront);
        tag.remove_picture_type(PictureType::CoverFront);
        tag.set_picture(0, picture);
    }
    file.save_to_path(path, WriteOptions::default())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_are_written_to_audio_and_optional_fields_can_be_cleared() {
        let dir = std::env::temp_dir().join(format!("music-metadata-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("audio.m4a");
        let cover = dir.join("cover.png");
        std::fs::write(&path, include_bytes!("../tests/fixtures/silence.m4a")).unwrap();
        std::fs::write(&cover, include_bytes!("../tests/fixtures/cover.png")).unwrap();
        let mut metadata = crate::library::UpdateTrackMetadata {
            title: "Edited title".into(),
            artist: Some("Artist".into()),
            album: Some("Album".into()),
            genre: Some("Genre".into()),
        };
        write_metadata(&path, &metadata, Some(&cover)).unwrap();
        let read = read_metadata(&path).unwrap();
        assert_eq!(read.title.as_deref(), Some("Edited title"));
        assert_eq!(read.artist.as_deref(), Some("Artist"));
        assert_eq!(read.album.as_deref(), Some("Album"));
        assert_eq!(read.genre.as_deref(), Some("Genre"));
        assert_eq!(
            read.cover.as_deref(),
            Some(include_bytes!("../tests/fixtures/cover.png").as_slice())
        );
        metadata.artist = None;
        metadata.album = None;
        metadata.genre = None;
        write_metadata(&path, &metadata, None).unwrap();
        let read = read_metadata(&path).unwrap();
        assert!(read.artist.is_none());
        assert!(read.album.is_none());
        assert!(read.genre.is_none());
        assert!(read.cover.is_some());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
