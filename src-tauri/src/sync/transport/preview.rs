use super::{client::call, protocol::Request};
use crate::repository::{Repository, Result};
use crate::sync::model::Blob;
use crate::sync::{Journal, Shared, io::with_repository, root, storage};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

pub(super) fn preview_data(r: &Repository, blob: &Blob) -> Result<Value> {
    if blob.size > storage::BLOCK {
        return Err("Обложка слишком большая для предпросмотра".into());
    }
    let bytes = storage::read_block(r, blob, 0)?;
    let mime = if blob.extension == "png" {
        "image/png"
    } else {
        "image/jpeg"
    };
    Ok(json!({"url":format!("data:{mime};base64,{}",STANDARD.encode(bytes))}))
}
pub async fn preview(
    app: tauri::AppHandle,
    s: Shared,
    side: String,
    hash: String,
) -> Result<String> {
    let value = if side == "local" {
        with_repository(&root(&app)?, move |r| {
            let j = r.get::<Journal>("sync_journal")?.ok_or("Нет сравнения")?;
            let blob = j
                .local
                .tracks
                .iter()
                .filter_map(|t| t.cover.as_ref())
                .find(|b| b.hash == hash)
                .ok_or("Обложка не найдена")?;
            preview_data(r, blob)
        })
        .await?
    } else if side == "remote" {
        let link = s
            .inner
            .lock()
            .map_err(|_| "Нет соединения")?
            .link
            .clone()
            .ok_or("Нет соединения")?;
        call::<Value>(&link, &Request::Preview { hash }).await?
    } else {
        return Err("Некорректная сторона".into());
    };
    Ok(value["url"].as_str().ok_or("Некорректная обложка")?.into())
}
