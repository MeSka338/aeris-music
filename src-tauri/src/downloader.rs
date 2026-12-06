use crate::{
    library::{self, Track, UpdateTrackMetadata},
    metadata::read_metadata,
};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tauri::{Emitter, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadItem {
    pub id: String,
    pub title: String,
    pub percent: f64,
    pub status: String,
    pub error: Option<String>,
    pub track: Option<Track>,
    pub cover_path: Option<String>,
    #[serde(skip)]
    url: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    session_id: String,
    items: Option<Vec<DownloadItem>>,
    item: Option<DownloadItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeDownloadResult {
    pub items: Vec<DownloadItem>,
}

// Run processes away from the UI thread, including playlist discovery.
#[tauri::command]
pub async fn download_youtube(
    app: tauri::AppHandle,
    session_id: String,
    url: String,
    cookies_browser: Option<String>,
) -> Result<YoutubeDownloadResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        download_playlist(app, session_id, url, cookies_browser)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn downloader(cookies_browser: Option<&str>) -> Result<Command, String> {
    let local_package = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.tools/yt-dlp");
    let local_deno = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.tools/deno/deno");
    let mut command = if local_package.join("yt_dlp").is_dir() {
        let mut command = Command::new("python3");
        command
            .args(["-m", "yt_dlp"])
            .env("PYTHONPATH", local_package);
        command
    } else {
        Command::new("yt-dlp")
    };
    command.args(["--ignore-config", "--no-warnings", "--no-colors"]);
    if let Some(browser) = cookies_browser.filter(|browser| !browser.is_empty()) {
        if !matches!(
            browser,
            "brave"
                | "chrome"
                | "chromium"
                | "edge"
                | "firefox"
                | "opera"
                | "safari"
                | "vivaldi"
                | "whale"
        ) {
            return Err("Неподдерживаемый браузер для авторизации".into());
        }
        command.args(["--cookies-from-browser", browser]);
    }
    if local_deno.is_file() {
        command.args(["--js-runtimes", &format!("deno:{}", local_deno.display())]);
    }
    Ok(command)
}

fn download_playlist(
    app: tauri::AppHandle,
    session_id: String,
    url: String,
    cookies_browser: Option<String>,
) -> Result<YoutubeDownloadResult, String> {
    validate_download_url(&url)?;
    let session_dir = session_dir(&app, &session_id)?;
    // Never reuse a previous session or overwrite its drafts.
    fs::create_dir_all(session_dir.parent().ok_or("Нет папки загрузок")?)
        .map_err(|e| e.to_string())?;
    fs::create_dir(&session_dir).map_err(|e| e.to_string())?;
    let result = stage_playlist(
        &session_dir,
        &url,
        || downloader(cookies_browser.as_deref()),
        |items, item| {
            let _ = app.emit(
                "youtube-download-progress",
                DownloadProgress {
                    session_id: session_id.clone(),
                    items,
                    item,
                },
            );
        },
    );
    if result.is_err() {
        let _ = fs::remove_dir_all(&session_dir);
    }
    result
}

fn stage_playlist(
    session_dir: &Path,
    url: &str,
    mut make_command: impl FnMut() -> Result<Command, String>,
    mut emit: impl FnMut(Option<Vec<DownloadItem>>, Option<DownloadItem>),
) -> Result<YoutubeDownloadResult, String> {
    let output = make_command()?
        .args([
            "--flat-playlist",
            "--dump-single-json",
            "--yes-playlist",
            "--ignore-errors",
            "--",
            url.trim(),
        ])
        .output()
        .map_err(|e| format!("Не удалось запустить yt-dlp: {e}"))?;
    let info: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| error_details(&String::from_utf8_lossy(&output.stderr)))?;
    if !info.is_object() {
        return Err(error_details(&String::from_utf8_lossy(&output.stderr)));
    }
    let mut items = playlist_items(&info, url)?;
    emit(Some(items.clone()), None);
    for item in &mut items {
        item.status = "downloading".into();
        emit(None, Some(item.clone()));
        let item_dir = session_dir.join(&item.id);
        let result = (|| {
            validate_download_url(&item.url)?;
            fs::create_dir(&item_dir).map_err(|e| e.to_string())?;
            let mut command = make_command()?;
            let soundcloud = is_soundcloud_url(&item.url);
            if soundcloud {
                // SoundCloud also serves Opus; normalize it to a library-supported format.
                command.args(["--extract-audio", "--audio-format", "mp3"]);
            }
            command
                .args([
                    "--no-playlist",
                    "--no-simulate",
                    "--progress",
                    "--newline",
                    "--progress-delta",
                    "0.3",
                    "--progress-template",
                    "download:progress:%(progress._percent_str)s",
                    "--embed-metadata",
                    "--embed-thumbnail",
                    "--convert-thumbnails",
                    "jpg",
                    "--format",
                    if soundcloud {
                        "bestaudio"
                    } else {
                        "bestaudio[ext=m4a]/bestaudio[ext=mp3]"
                    },
                    "--output",
                ])
                .arg(item_dir.join("audio.%(ext)s"))
                .args(["--print", "after_move:filepath", "--", &item.url]);
            let path = run_download(&mut command, |percent| {
                item.percent = percent;
                item.status = if percent >= 100.0 {
                    "processing"
                } else {
                    "downloading"
                }
                .into();
                emit(None, Some(item.clone()));
            })?;
            // Only accept the completed audio produced inside this item's staging folder.
            let path = path.canonicalize().map_err(|e| e.to_string())?;
            if path.parent()
                != Some(
                    item_dir
                        .canonicalize()
                        .map_err(|e| e.to_string())?
                        .as_path(),
                )
            {
                return Err("Загрузчик вернул неверный путь к файлу".into());
            }
            let metadata = read_metadata(&path)?;
            if let (Some(data), Some(extension)) = (&metadata.cover, &metadata.cover_extension) {
                let cover = item_dir.join(format!("cover.{extension}"));
                fs::write(&cover, data).map_err(|e| e.to_string())?;
                item.cover_path = Some(cover.to_string_lossy().to_string());
            }
            item.track = Some(Track {
                id: item.id.clone(),
                title: metadata.title.unwrap_or_else(|| item.title.clone()),
                file_name: path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string(),
                hash: None,
                artist: metadata.artist,
                album: metadata.album,
                genre: metadata.genre,
                duration: metadata.duration,
                cover_file_name: None,
            });
            Ok::<_, String>(())
        })();
        match result {
            Ok(()) => {
                item.status = "ready".into();
                item.percent = 100.0;
            }
            Err(error) => {
                item.status = "failed".into();
                item.error = Some(error);
            }
        }
        emit(None, Some(item.clone()));
    }
    Ok(YoutubeDownloadResult { items })
}

fn playlist_items(info: &Value, source_url: &str) -> Result<Vec<DownloadItem>, String> {
    let entries = info
        .get("entries")
        .and_then(Value::as_array)
        .map(|entries| entries.iter().collect::<Vec<_>>())
        .unwrap_or_else(|| vec![info]);
    if entries.is_empty() {
        return Err("В плейлисте нет треков".into());
    }
    Ok(entries
        .into_iter()
        .enumerate()
        .map(|(index, entry)| {
            let id = entry.get("id").and_then(Value::as_str).unwrap_or_default();
            let url = ["webpage_url", "url"]
                .iter()
                .filter_map(|key| entry.get(key).and_then(Value::as_str))
                .find(|url| validate_download_url(url).is_ok())
                .map(str::to_string)
                .unwrap_or_else(|| {
                    if info.get("entries").is_none() {
                        source_url.trim().to_string()
                    } else if is_soundcloud_url(source_url) {
                        // Flat SoundCloud playlists can contain only numeric track IDs.
                        if !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit()) {
                            format!("https://api-v2.soundcloud.com/tracks/{id}")
                        } else {
                            String::new()
                        }
                    } else {
                        format!("https://www.youtube.com/watch?v={id}")
                    }
                });
            DownloadItem {
                id: index.to_string(),
                title: entry
                    .get("title")
                    .and_then(Value::as_str)
                    .unwrap_or("Недоступный трек")
                    .into(),
                percent: 0.0,
                status: "queued".into(),
                error: None,
                track: None,
                cover_path: None,
                url,
            }
        })
        .collect())
}

// Drain both pipes concurrently: a large playlist/process output must never block a child.
fn run_download(command: &mut Command, mut progress: impl FnMut(f64)) -> Result<PathBuf, String> {
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Не удалось запустить yt-dlp: {e}"))?;
    let stdout = child.stdout.take().ok_or("Нет вывода загрузчика")?;
    let stderr = child.stderr.take().ok_or("Нет вывода ошибок загрузчика")?;
    let (sender, receiver) = std::sync::mpsc::channel();
    let streams: Vec<(bool, Box<dyn Read + Send>)> =
        vec![(true, Box::new(stdout)), (false, Box::new(stderr))];
    let readers = streams
        .into_iter()
        .map(|(is_stdout, stream)| {
            let sender = sender.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stream).lines() {
                    if sender.send((is_stdout, line)).is_err() {
                        break;
                    }
                }
            })
        })
        .collect::<Vec<_>>();
    drop(sender);
    let mut errors = Vec::new();
    let mut completed_path = None;
    for (is_stdout, line) in receiver {
        match line {
            Ok(line) => {
                if let Some(percent) = parse_progress(&line) {
                    progress(percent);
                } else if is_stdout {
                    let path = PathBuf::from(line.trim());
                    if path.is_file() {
                        completed_path = Some(path);
                    }
                } else {
                    errors.push(line);
                    if errors.len() > 8 {
                        errors.remove(0);
                    }
                }
            }
            Err(error) => errors.push(error.to_string()),
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    for reader in readers {
        reader
            .join()
            .map_err(|_| "Не удалось прочитать вывод загрузчика")?;
    }
    if !status.success() {
        return Err(error_details(&errors.join("\n")));
    }
    completed_path.ok_or_else(|| error_details(&errors.join("\n")))
}

fn parse_progress(line: &str) -> Option<f64> {
    let percent = line
        .trim()
        .strip_prefix("progress:")?
        .trim()
        .trim_end_matches('%')
        .parse::<f64>()
        .ok()?;
    percent.is_finite().then(|| percent.clamp(0.0, 100.0))
}

fn error_details(stderr: &str) -> String {
    let details = stderr
        .lines()
        .rev()
        .take(6)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n");
    if details.trim().is_empty() {
        "Не удалось скачать аудио с YouTube или SoundCloud".into()
    } else {
        details
    }
}

fn validate_id(id: &str) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Неверный идентификатор загрузки".into());
    }
    Ok(())
}

fn session_dir(app: &tauri::AppHandle, session_id: &str) -> Result<PathBuf, String> {
    validate_id(session_id)?;
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("youtube-downloads")
        .join(session_id))
}

#[tauri::command]
pub async fn save_youtube_track(
    app: tauri::AppHandle,
    session_id: String,
    item_id: String,
    metadata: UpdateTrackMetadata,
    cover_path: Option<String>,
    destination: String,
    folder_path: Option<String>,
) -> Result<Option<Track>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_id(&item_id)?;
        if metadata.title.trim().is_empty() {
            return Err("Введите название трека".into());
        }
        if !matches!(destination.as_str(), "library" | "folder" | "both") {
            return Err("Выберите место сохранения".into());
        }
        let dir = session_dir(&app, &session_id)?.join(&item_id);
        let source = fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .map(|e| e.path())
            .find(|path| {
                path.file_stem().and_then(|s| s.to_str()) == Some("audio")
                    && matches!(
                        path.extension().and_then(|s| s.to_str()),
                        Some("m4a" | "mp3")
                    )
            })
            .ok_or("Скачанный файл не найден")?;
        crate::metadata::write_metadata(&source, &metadata, cover_path.as_deref().map(Path::new))?;
        let folder_file = if destination != "library" {
            let folder = PathBuf::from(
                folder_path
                    .filter(|p| !p.trim().is_empty())
                    .ok_or("Выберите папку")?,
            );
            fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
            let name: String = metadata
                .title
                .chars()
                .take(40)
                .map(|c| {
                    if c.is_control() || "/\\:*?\"<>|".contains(c) {
                        '_'
                    } else {
                        c
                    }
                })
                .collect();
            let extension = source.extension().and_then(|s| s.to_str()).unwrap_or("m4a");
            let path = folder.join(format!("{name} [{session_id}-{item_id}].{extension}"));
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
                .map_err(|e| e.to_string())?;
            let copied = fs::File::open(&source)
                .and_then(|mut source| std::io::copy(&mut source, &mut file));
            if let Err(error) = copied {
                let _ = fs::remove_file(&path);
                return Err(error.to_string());
            }
            Some(path)
        } else {
            None
        };
        let track = if destination != "folder" {
            match library::import_track(app, source.to_string_lossy().to_string()) {
                Ok(track) => Some(track),
                Err(error) => {
                    if let Some(path) = folder_file {
                        let _ = fs::remove_file(path);
                    }
                    return Err(error);
                }
            }
        } else {
            None
        };
        // A successful commit must not become a reported failure because of cleanup.
        if let Err(error) = fs::remove_dir_all(&dir) {
            eprintln!("Не удалось удалить черновик: {error}");
        }
        Ok(track)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn discard_youtube_download(
    app: tauri::AppHandle,
    session_id: String,
    item_id: Option<String>,
) -> Result<(), String> {
    let mut dir = session_dir(&app, &session_id)?;
    if let Some(id) = item_id {
        validate_id(&id)?;
        dir = dir.join(id);
    }
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn is_soundcloud_url(url: &str) -> bool {
    tauri::Url::parse(url.trim())
        .ok()
        .and_then(|url| url.host_str().map(str::to_owned))
        .is_some_and(|host| {
            matches!(
                host.as_str(),
                "soundcloud.com"
                    | "www.soundcloud.com"
                    | "m.soundcloud.com"
                    | "on.soundcloud.com"
                    | "soundcloud.app.goo.gl"
                    | "api.soundcloud.com"
                    | "api-v2.soundcloud.com"
            )
        })
}

fn validate_download_url(url: &str) -> Result<(), String> {
    let parsed = tauri::Url::parse(url.trim())
        .map_err(|_| "Введите ссылку на YouTube или SoundCloud".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Ссылка должна начинаться с https://".into());
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some_and(|port| port != 443)
    {
        return Err("Ссылка содержит неподдерживаемые параметры подключения".into());
    }
    if !is_soundcloud_url(url)
        && !matches!(
            parsed.host_str(),
            Some(
                "youtube.com"
                    | "www.youtube.com"
                    | "m.youtube.com"
                    | "music.youtube.com"
                    | "youtu.be"
            )
        )
    {
        return Err("Поддерживаются ссылки на YouTube и SoundCloud".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn soundcloud_links_and_playlist_entries_keep_their_source() {
        for url in [
            "https://soundcloud.com/artist/track",
            "https://www.soundcloud.com/artist/sets/album",
            "https://m.soundcloud.com/artist/track?si=shared",
            "https://on.soundcloud.com/abc123",
            "https://soundcloud.app.goo.gl/abc123",
        ] {
            assert!(validate_download_url(url).is_ok(), "{url}");
        }
        for url in [
            "https://soundcloud.com.evil.example/track",
            "https://evil.example/soundcloud.com/track",
            "https://soundcloud.com@evil.example/track",
            "http://soundcloud.com/artist/track",
            "https://soundcloud.com:8080/artist/track",
        ] {
            assert!(validate_download_url(url).is_err(), "{url}");
        }
        let items = playlist_items(
            &serde_json::json!({"entries": [
                {"id":"123", "url":"https://api-v2.soundcloud.com/tracks/123?secret_token=s-test"},
                {"id":"456", "webpage_url":"https://soundcloud.com/artist/song"},
                {"id":"789"}, null
            ]}),
            "https://soundcloud.com/artist/sets/album",
        )
        .unwrap();
        assert_eq!(
            items[0].url,
            "https://api-v2.soundcloud.com/tracks/123?secret_token=s-test"
        );
        assert_eq!(items[1].url, "https://soundcloud.com/artist/song");
        assert_eq!(items[2].url, "https://api-v2.soundcloud.com/tracks/789");
        assert!(items[3].url.is_empty());
        let single = playlist_items(
            &serde_json::json!({
                "id":"123", "url":"https://cdn.example/audio.mp3"
            }),
            "https://soundcloud.com/artist/song/s-private",
        )
        .unwrap();
        assert_eq!(
            single[0].url,
            "https://soundcloud.com/artist/song/s-private"
        );
    }

    #[test]
    fn playlist_preserves_unavailable_and_duplicate_entries() {
        let items = playlist_items(
            &serde_json::json!({"entries": [
                {"id":"a", "title":"First", "url":"https://www.youtube.com/watch?v=a"},
                {"id":"b", "title":"[Private video]"}, null,
                {"id":"a", "title":"Repeated"}
            ]}),
            "https://youtube.com/playlist?list=test",
        )
        .unwrap();
        assert_eq!(items.len(), 4);
        assert_eq!(items[3].id, "3");
        assert_eq!(items[1].status, "queued");
        assert!(items[1].url.ends_with("v=b"));
        assert_eq!(items[2].title, "Недоступный трек");
    }

    #[test]
    fn single_video_and_empty_playlist() {
        assert_eq!(
            playlist_items(
                &serde_json::json!({"id":"a", "title":"Song"}),
                "https://youtu.be/a"
            )
            .unwrap()
            .len(),
            1
        );
        assert!(
            playlist_items(
                &serde_json::json!({"entries":[]}),
                "https://youtube.com/playlist?list=test"
            )
            .is_err()
        );
    }

    #[test]
    fn progress_is_machine_readable_and_bounded() {
        assert_eq!(parse_progress("progress: 52.3%"), Some(52.3));
        assert_eq!(parse_progress("progress: 101%"), Some(100.0));
        assert_eq!(parse_progress("progress: NA"), None);
        assert_eq!(parse_progress("progress: NaN"), None);
        assert_eq!(parse_progress("ERROR: unavailable"), None);
    }

    #[test]
    fn staging_identifiers_cannot_escape_directory() {
        for id in ["", "..", "../music", "/tmp", "x/y", "x\\y"] {
            assert!(validate_id(id).is_err());
        }
        assert!(validate_id("download-123").is_ok());
        assert!(validate_download_url("https://youtube.com.evil.example/watch?v=a").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn soundcloud_playlist_stages_audio_with_conversion_and_metadata() {
        let dir =
            std::env::temp_dir().join(format!("music-soundcloud-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/silence.m4a");
        let mut command_index = 0;
        let result = stage_playlist(&dir, "https://soundcloud.com/artist/sets/album", || {
            let mut command = Command::new("sh");
            if command_index == 0 {
                command.args(["-c", "printf '%s' \"$1\"", "test"])
                    .arg(serde_json::json!({"entries": [{
                        "id":"123", "title":"SoundCloud song",
                        "url":"https://api-v2.soundcloud.com/tracks/123"
                    }]}).to_string());
            } else {
                command.args(["-c", r#"
                    source=$1; destination=$2; shift 2
                    case " $* " in *" --extract-audio --audio-format mp3 "*) ;; *) exit 2 ;; esac
                    case " $* " in *" https://api-v2.soundcloud.com/tracks/123 "*) ;; *) exit 3 ;; esac
                    cp "$source" "$destination"
                    printf '%s\n' "$destination"
                "#, "test"]).arg(&fixture).arg(dir.join("0/audio.m4a"));
            }
            command_index += 1;
            Ok(command)
        }, |_, _| {}).unwrap();
        assert_eq!(command_index, 2);
        assert_eq!(
            result.items[0].status, "ready",
            "{:?}",
            result.items[0].error
        );
        assert!(result.items[0].track.is_some());
        assert!(dir.join("0/audio.m4a").is_file());
        assert!(!dir.join("library.json").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn playlist_failure_keeps_next_track_and_stages_without_importing() {
        let dir = std::env::temp_dir().join(format!("music-playlist-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/silence.m4a");
        let mut command_index = 0;
        let mut events = Vec::new();
        let result = stage_playlist(&dir, "https://youtube.com/playlist?list=test", || {
            let mut command = Command::new("sh");
            match command_index {
                0 => {
                    command.args(["-c", "printf '%s' \"$1\"", "test"])
                        .arg(serde_json::json!({"entries": [
                            {"id":"a", "title":"Private video"},
                            {"id":"b", "title":"Available song"}
                        ]}).to_string());
                }
                1 => { command.args(["-c", "echo 'ERROR: private video' >&2; exit 1"]); }
                2 => {
                    command.args(["-c", "cp \"$1\" \"$2\"; echo 'progress: 50%'; echo 'progress: 100%'; printf '%s\\n' \"$2\"", "test"])
                        .arg(&fixture).arg(dir.join("1/audio.m4a"));
                }
                _ => panic!("Unexpected download"),
            }
            command_index += 1;
            Ok(command)
        }, |items, item| events.push((items, item))).unwrap();
        assert_eq!(command_index, 3);
        assert_eq!(result.items[0].status, "failed");
        assert!(
            result.items[0]
                .error
                .as_ref()
                .unwrap()
                .contains("private video")
        );
        assert_eq!(result.items[1].status, "ready");
        assert!(result.items[1].track.is_some());
        assert!(dir.join("1/audio.m4a").is_file());
        assert!(!dir.join("library.json").exists());
        assert!(!dir.join("music").exists());
        assert_eq!(events[0].0.as_ref().unwrap().len(), 2);
        assert!(events.iter().any(|(_, item)| {
            item.as_ref()
                .is_some_and(|item| item.id == "1" && item.percent == 50.0)
        }));
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn failed_process_does_not_prevent_next_download() {
        let mut failed = Command::new("sh");
        failed.args(["-c", "echo 'ERROR: private video' >&2; exit 1"]);
        assert!(
            run_download(&mut failed, |_| {})
                .unwrap_err()
                .contains("private video")
        );
        let path = std::env::temp_dir().join(format!("music-download-test-{}", std::process::id()));
        fs::write(&path, b"completed audio").unwrap();
        let mut success = Command::new("sh");
        success
            .args([
                "-c",
                "echo 'progress: 25.0%'; echo 'progress: 100.0%'; printf '%s\\n' \"$1\"",
                "test",
            ])
            .arg(&path);
        let mut updates = Vec::new();
        assert_eq!(
            run_download(&mut success, |value| updates.push(value)).unwrap(),
            path
        );
        assert_eq!(updates, vec![25.0, 100.0]);
        fs::remove_file(path).unwrap();
    }
}
