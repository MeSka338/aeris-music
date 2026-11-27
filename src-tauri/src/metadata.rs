use lofty::file::{AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use lofty::tag::Accessor;
use std::path::Path;
use lofty::picture::MimeType;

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

    let duration = tagged_file
        .properties()
        .duration()
        .as_secs_f64();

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