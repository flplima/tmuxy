//! An image pasted into a pane: its bytes come as the invoke's raw body and
//! its type as the `Tmuxy-Image-Type` header (the IPC sets `Content-Type` to
//! its own body's), and the core's store
//! (`tmuxy_core::paste_image`) saves them. The web build's
//! `POST /api/paste-image`.
//!
//! WebKitGTK hands the page's paste event no image from the system
//! clipboard, so the page asks `paste_clipboard_image` to read it here.

use std::path::PathBuf;

use tauri::ipc::{InvokeBody, Request};
use tauri::Manager;
use tmuxy_core::paste_image::{PasteImageError, PasteImages};
use tmuxy_core::CommandError;

#[cfg(target_os = "linux")]
mod clipboard;

const IMAGE_TYPE_HEADER: &str = "tmuxy-image-type";

/// The path the image was saved to, for the page to paste into the pane.
/// Refused for a window attached over ssh, as the web server refuses it.
#[tauri::command]
pub async fn paste_image(
    window: tauri::WebviewWindow,
    request: Request<'_>,
) -> Result<PathBuf, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::invalid("send the image as raw bytes"));
    };
    let content_type = request
        .headers()
        .get(IMAGE_TYPE_HEADER)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    save(&window, content_type, body.clone()).await
}

/// The image on the system clipboard, saved as `paste_image` saves one, and
/// its path; none when the clipboard holds no image of a type a paste takes.
#[tauri::command]
pub async fn paste_clipboard_image(
    window: tauri::WebviewWindow,
) -> Result<Option<PathBuf>, CommandError> {
    #[cfg(target_os = "linux")]
    let image = clipboard::image(&window).await;
    #[cfg(not(target_os = "linux"))]
    let image: Option<(&str, Vec<u8>)> = None;
    match image {
        Some((content_type, body)) => save(&window, content_type, body).await.map(Some),
        None => Ok(None),
    }
}

/// Save `body` in the window's own tmux target, so a window on an ssh host
/// is refused.
async fn save(
    window: &tauri::WebviewWindow,
    content_type: &str,
    body: Vec<u8>,
) -> Result<PathBuf, CommandError> {
    let store = window.state::<PasteImages>().inner().clone();
    crate::windows::scoped(window, store.paste(content_type, body))
        .await
        .map_err(|error| match error {
            PasteImageError::Remote => CommandError::unavailable(error.to_string()),
            PasteImageError::Save(ref cause) => {
                tracing::warn!(error = %cause, "could not save pasted image");
                CommandError::unavailable(error.to_string())
            }
            _ => CommandError::invalid(error.to_string()),
        })
}
