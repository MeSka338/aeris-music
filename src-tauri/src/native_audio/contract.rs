//! JSON boundary shared by the iOS command and host-side contract tests.
use serde_json::Value;
use std::{
    collections::HashSet,
    path::{Component, Path},
};

type Result<T> = std::result::Result<T, String>;

pub(super) fn validate(action: &str, payload: &Value) -> Result<()> {
    if !payload.is_object() {
        return Err("Audio payload must be an object".into());
    }
    match action {
        "state" | "play" | "pause" | "next" | "previous" | "mute" | "stop" => {}
        "seek" | "volume" => {
            let key = if action == "seek" { "time" } else { "value" };
            if !payload[key].as_f64().is_some_and(f64::is_finite) {
                return Err(format!("Missing or invalid {key}"));
            }
        }
        "repeat" => {
            if !matches!(payload["mode"].as_str(), Some("off" | "one")) {
                return Err("Invalid repeat mode".into());
            }
        }
        "queue" | "playTrack" => {
            let tracks = payload["tracks"].as_array().ok_or("Missing tracks")?;
            let mut ids = HashSet::new();
            for track in tracks {
                let id = track["id"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .ok_or("Missing track id")?;
                if !ids.insert(id) {
                    return Err("Duplicate track id".into());
                }
                asset_name(track["fileName"].as_str().ok_or("Missing file name")?)?;
                if !track["coverFileName"].is_null() {
                    asset_name(
                        track["coverFileName"]
                            .as_str()
                            .ok_or("Invalid cover file name")?,
                    )?;
                }
                for key in ["title", "artist", "album"] {
                    if !track[key].is_null() && !track[key].is_string() {
                        return Err(format!("Invalid track {key}"));
                    }
                }
            }
            if action == "playTrack" && !payload["id"].as_str().is_some_and(|id| ids.contains(id)) {
                return Err("Track is absent from queue".into());
            }
        }
        _ => return Err("Unknown audio action".into()),
    }
    Ok(())
}
fn asset_name(name: &str) -> Result<()> {
    let mut components = Path::new(name).components();
    if name.contains('\0')
        || !matches!(components.next(), Some(Component::Normal(_)))
        || components.next().is_some()
    {
        return Err("Invalid library file name".into());
    }
    Ok(())
}
pub(super) fn resolve_tracks(payload: &mut Value, directory: &Path) -> Result<()> {
    if let Some(tracks) = payload.get_mut("tracks").and_then(Value::as_array_mut) {
        for track in tracks {
            let name = track["fileName"].as_str().ok_or("Missing file name")?;
            asset_name(name)?;
            let path = directory
                .join("music")
                .join(name)
                .to_string_lossy()
                .into_owned();
            let cover = track["coverFileName"]
                .as_str()
                .map(|name| {
                    asset_name(name)?;
                    Ok::<_, String>(
                        directory
                            .join("covers")
                            .join(name)
                            .to_string_lossy()
                            .into_owned(),
                    )
                })
                .transpose()?
                .unwrap_or_default();
            track["path"] = path.into();
            track["coverPath"] = cover.into();
            for key in ["title", "artist", "album"] {
                if track[key].is_null() {
                    track[key] = "".into();
                }
            }
        }
    }
    Ok(())
}
pub(super) fn snapshot(value: &Value) -> Result<()> {
    if !value.is_object()
        || !value["revision"]
            .as_u64()
            .is_some_and(|n| n <= 9_007_199_254_740_991)
        || value.get("id").is_none()
        || !(value["id"].is_null() || value["id"].as_str().is_some_and(|id| !id.is_empty()))
        || !value["isPlaying"].is_boolean()
        || !value["isMuted"].is_boolean()
        || !matches!(value["repeatMode"].as_str(), Some("one" | "off"))
        || !["currentTime", "duration"].iter().all(|key| {
            value[key]
                .as_f64()
                .is_some_and(|n| n.is_finite() && n >= 0.0)
        })
        || !value["volume"]
            .as_f64()
            .is_some_and(|n| n.is_finite() && (0.0..=1.0).contains(&n))
    {
        return Err("Invalid native audio snapshot".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn command_fixtures_match_the_native_contract() {
        let cases: Value = serde_json::from_str(include_str!(
            "../../../tests/fixtures/native-audio-contract.json"
        ))
        .unwrap();
        for case in cases.as_array().unwrap() {
            assert_eq!(
                validate(case["action"].as_str().unwrap(), &case["payload"]).is_ok(),
                case["valid"].as_bool().unwrap(),
                "{}",
                case["name"]
            );
        }
    }
    #[test]
    fn asset_paths_and_nullable_metadata_are_resolved_without_trusting_client_paths() {
        let mut payload = json!({"tracks":[{"id":"a","fileName":"a.m4a","coverFileName":"cover.png","path":"/untrusted","artist":null}]});
        validate("queue", &payload).unwrap();
        resolve_tracks(&mut payload, Path::new("/library")).unwrap();
        assert_eq!(payload["tracks"][0]["path"], "/library/music/a.m4a");
        assert_eq!(
            payload["tracks"][0]["coverPath"],
            "/library/covers/cover.png"
        );
        assert_eq!(payload["tracks"][0]["artist"], "");
        for name in ["", ".", "..", "../a", "/a", "a/b", "a\0b"] {
            assert!(asset_name(name).is_err(), "{name}");
        }
    }
    #[test]
    fn snapshots_require_safe_revision_and_typed_finite_fields() {
        let good = json!({"revision":1,"id":null,"isPlaying":false,"currentTime":0,"duration":0,"volume":1,"isMuted":false,"repeatMode":"off"});
        snapshot(&good).unwrap();
        for (key, bad) in [
            ("revision", json!(9_007_199_254_740_992u64)),
            ("revision", json!(-1)),
            ("id", json!(false)),
            ("duration", json!(-1)),
            ("volume", json!(2)),
            ("repeatMode", json!("all")),
            ("isPlaying", json!("yes")),
        ] {
            let mut value = good.clone();
            value[key] = bad;
            assert!(snapshot(&value).is_err(), "{key}");
        }
        assert!(snapshot(&json!({"revision":2})).is_err());
    }
}
