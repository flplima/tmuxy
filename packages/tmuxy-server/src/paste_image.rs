//! `POST /api/paste-image`: the body saved by the core's store
//! (`tmuxy_core::paste_image`), answered with the path it wrote.

use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::routing::{post, MethodRouter};
use axum::Json;
use serde::Serialize;
use tmuxy_core::paste_image::{PasteImageError, MAX_BYTES};

use crate::state::AppState;

pub(crate) fn route() -> MethodRouter<Arc<AppState>> {
    post(upload).layer(DefaultBodyLimit::max(MAX_BYTES))
}

#[derive(Serialize)]
struct UploadedImage {
    path: PathBuf,
}

async fn upload(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<UploadedImage>), (StatusCode, String)> {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    match state.paste_images.paste(content_type, body.to_vec()).await {
        Ok(path) => Ok((StatusCode::CREATED, Json(UploadedImage { path }))),
        Err(error) => {
            let status = match &error {
                PasteImageError::Remote => StatusCode::NOT_IMPLEMENTED,
                PasteImageError::UnsupportedType => StatusCode::UNSUPPORTED_MEDIA_TYPE,
                PasteImageError::TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
                PasteImageError::Invalid => StatusCode::UNPROCESSABLE_ENTITY,
                PasteImageError::Save(cause) => {
                    tracing::warn!(error = %cause, "could not save pasted image");
                    StatusCode::INTERNAL_SERVER_ERROR
                }
            };
            Err((status, error.to_string()))
        }
    }
}

#[cfg(test)]
mod tests;
