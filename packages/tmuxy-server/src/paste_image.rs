use std::io::{self, Write};
use std::path::{Path, PathBuf};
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
    /// Writes `body` to a new file, removing the oldest screenshots first
    /// when the store is full.
    fn save(&self, body: &[u8]) -> io::Result<PathBuf> {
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
        evict_oldest(root.path(), MAX_FILES - 1)?;
        let mut file = Builder::new()
            .prefix("screenshot-")
            .suffix(".png")
            .tempfile_in(root.path())?;
        file.write_all(body)?;
        let (_, path) = file.keep()?;
        Ok(path)
    }
}

/// Removes files, oldest first (by modification time, then name), until at
/// most `keep` are left. A file its expiry timer removes meanwhile is skipped.
fn evict_oldest(root: &Path, keep: usize) -> io::Result<()> {
    let gone = |error: &io::Error| error.kind() == io::ErrorKind::NotFound;
    let mut files = Vec::new();
    for entry in root.read_dir()? {
        let entry = entry?;
        match entry.metadata().and_then(|meta| meta.modified()) {
            Ok(modified) => files.push((modified, entry.path())),
            Err(error) if gone(&error) => {}
            Err(error) => return Err(error),
        }
    }
    files.sort();
    let excess = files.len().saturating_sub(keep);
    for (_, path) in files.into_iter().take(excess) {
        match std::fs::remove_file(path) {
            Err(error) if !gone(&error) => return Err(error),
            _ => {}
        }
    }
    Ok(())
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
        let expired = saved.clone();
        tokio::spawn(async move {
            tokio::time::sleep(LIFETIME).await;
            let _ = tokio::fs::remove_file(expired).await;
        });
        Ok::<_, io::Error>(saved)
    })
    .await
    .map_err(save_error)?
    .map_err(save_error)?;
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

#[cfg(test)]
mod tests;
