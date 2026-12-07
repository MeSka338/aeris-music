//! iOS owns audio and Now Playing even when the WebView is suspended.
use serde_json::Value;
use std::{
    ffi::{CStr, CString, c_char},
    path::{Component, Path},
    sync::OnceLock,
};
use tauri::Emitter;

static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
unsafe extern "C" {
    fn aeris_audio_command(json: *const c_char) -> *mut c_char;
    fn aeris_audio_free(value: *mut c_char);
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn aeris_audio_state(json: *const c_char) {
    if json.is_null() {
        return;
    }
    if let Some(app) = APP.get() {
        if let Ok(value) =
            serde_json::from_slice::<Value>(unsafe { CStr::from_ptr(json) }.to_bytes())
        {
            let _ = app.emit("native-audio-state", value);
        }
    }
}

fn library_asset(directory: &Path, name: &str) -> Result<String, String> {
    let mut components = Path::new(name).components();
    if !matches!(components.next(), Some(Component::Normal(_))) || components.next().is_some() {
        return Err("Invalid library file name".into());
    }
    Ok(directory.join(name).to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn native_audio(
    app: tauri::AppHandle,
    action: String,
    mut payload: Value,
) -> Result<Value, String> {
    let _ = APP.set(app.clone());
    if let Some(tracks) = payload.get_mut("tracks").and_then(Value::as_array_mut) {
        let root = crate::library::get_library_dir(&app)?;
        for track in tracks {
            let path = library_asset(
                &root.join("music"),
                track["fileName"].as_str().ok_or("Missing file name")?,
            )?;
            let cover = track["coverFileName"]
                .as_str()
                .map(|name| library_asset(&root.join("covers"), name))
                .transpose()?;
            track["path"] = path.into();
            track["coverPath"] = cover.unwrap_or_default().into();
            // Avoid NSNull in MediaPlayer string metadata.
            for key in ["title", "artist", "album"] {
                if !track[key].is_string() {
                    track[key] = "".into();
                }
            }
        }
    }
    let request =
        CString::new(serde_json::json!({"action": action, "payload": payload}).to_string())
            .map_err(|e| e.to_string())?;
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let result = unsafe {
            let response = aeris_audio_command(request.as_ptr());
            if response.is_null() {
                Err("Native audio returned no response".to_string())
            } else {
                let result = serde_json::from_slice::<Value>(CStr::from_ptr(response).to_bytes())
                    .map_err(|e| e.to_string());
                aeris_audio_free(response);
                result
            }
        };
        let _ = sender.send(result);
    })
    .map_err(|e| e.to_string())?;
    let result = receiver.await.map_err(|e| e.to_string())??;
    if let Some(error) = result["error"].as_str() {
        return Err(error.into());
    }
    Ok(result)
}
