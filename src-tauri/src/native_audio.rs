//! iOS owns audio and Now Playing even when the WebView is suspended.
use serde_json::Value;
use std::{
    ffi::{CStr, CString, c_char},
    sync::OnceLock,
};
use tauri::Emitter;

#[path = "native_audio/contract.rs"]
mod contract;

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
            if contract::snapshot(&value).is_ok() {
                let _ = app.emit("native-audio-state", value);
            }
        }
    }
}

#[tauri::command]
pub async fn native_audio(
    app: tauri::AppHandle,
    action: String,
    mut payload: Value,
) -> Result<Value, String> {
    let _ = APP.set(app.clone());
    contract::validate(&action, &payload)?;
    if matches!(action.as_str(), "queue" | "playTrack") {
        let handle = app.clone();
        let root = crate::blocking::run(move || crate::library::get_library_dir(&handle)).await?;
        contract::resolve_tracks(&mut payload, &root)?;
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
    contract::snapshot(&result)?;
    Ok(result)
}
