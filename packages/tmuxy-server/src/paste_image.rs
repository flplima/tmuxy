use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::routing::{post, MethodRouter};
use axum::Json;
use serde::Serialize;
use tempfile::{Builder, TempDir};

use crate::state::AppState;

const MAX_BYTES: usize = 10 * 1024 * 1024;
const MAX_PIXELS: u64 = 40_000_000;
const MAX_FILES: usize = 32;
const LIFETIME: Duration = Duration::from_secs(8 * 60 * 60);

#[derive(Default)]
pub(crate) struct PasteImages(Mutex<Option<TempDir>>);

impl PasteImages {
    fn save(&self, body: &[u8]) -> io::Result<Option<PathBuf>> {
        let mut dir = self
            .0
            .lock()
            .map_err(|_| io::Error::other("upload lock poisoned"))?;
        if dir.is_none() {
            let mut builder = Builder::new();
            builder.prefix("tmuxy-paste-");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                builder.permissions(std::fs::Permissions::from_mode(0o700));
            }
            *dir = Some(builder.tempdir()?);
        }
        let root = dir
            .as_ref()
            .ok_or_else(|| io::Error::other("missing upload directory"))?;
        if root.path().read_dir()?.take(MAX_FILES).count() >= MAX_FILES {
            return Ok(None);
        }
        let mut file = Builder::new()
            .prefix("screenshot-")
            .suffix(".png")
            .tempfile_in(root.path())?;
        file.write_all(body)?;
        let (_, path) = file.keep()?;
        Ok(Some(path))
    }
}

pub(crate) fn route() -> MethodRouter<Arc<AppState>> {
    post(upload).layer(DefaultBodyLimit::max(MAX_BYTES))
}

#[derive(Serialize)]
struct UploadedImage {
    path: PathBuf,
}

type UploadError = (StatusCode, &'static str);

async fn upload(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<UploadedImage>), UploadError> {
    if tmuxy_core::session::ssh_target().is_some() {
        return Err((
            StatusCode::NOT_IMPLEMENTED,
            "Image paste requires a local tmux server.",
        ));
    }
    if headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        != Some("image/png")
    {
        return Err((
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Paste a PNG screenshot.",
        ));
    }
    if !valid_png_header(&body) {
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            "The PNG header is invalid or the image exceeds 40 megapixels.",
        ));
    }
    let path = tokio::task::spawn_blocking(move || {
        let saved = state.paste_images.save(&body)?;
        if let Some(path) = saved.clone() {
            tokio::spawn(async move {
                tokio::time::sleep(LIFETIME).await;
                let _ = tokio::fs::remove_file(path).await;
            });
        }
        Ok::<_, io::Error>(saved)
    })
    .await
    .map_err(save_error)?
    .map_err(save_error)?
    .ok_or((
        StatusCode::TOO_MANY_REQUESTS,
        "The screenshot storage is full.",
    ))?;
    Ok((StatusCode::CREATED, Json(UploadedImage { path })))
}

fn save_error(error: impl std::fmt::Display) -> UploadError {
    tracing::warn!(%error, "could not save pasted image");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        "Could not save the screenshot.",
    )
}

fn valid_png_header(body: &[u8]) -> bool {
    let Some(header) = body.get(..33) else {
        return false;
    };
    if !header.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR") {
        return false;
    }
    let width = u64::from(u32::from_be_bytes([
        header[16], header[17], header[18], header[19],
    ]));
    let height = u64::from(u32::from_be_bytes([
        header[20], header[21], header[22], header[23],
    ]));
    width > 0 && height > 0 && width * height <= MAX_PIXELS
}
