//! Images pasted into a pane, saved where the pane's programs can read them:
//! one private directory per process, removed when it ends. The web server
//! takes them over `POST /api/paste-image`, the desktop app over its
//! `paste_image` command; both answer the path this writes.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tempfile::{Builder, TempDir};

use format::ImageFormat;

mod format;

/// The types a pasted image may be, in the order a clipboard offering
/// several is read in.
pub const CONTENT_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/// The largest image a paste may carry.
pub const MAX_BYTES: usize = 10 * 1024 * 1024;
const MAX_FILES: usize = 32;
const LIFETIME: Duration = Duration::from_secs(8 * 60 * 60);

/// Why a pasted image was not saved. Each message is the one the user sees.
#[derive(Debug, thiserror::Error)]
pub enum PasteImageError {
    #[error("Image paste requires a local tmux server.")]
    Remote,
    #[error("Paste a PNG, JPEG, WebP or GIF image.")]
    UnsupportedType,
    #[error("The image exceeds the 10 MiB upload limit.")]
    TooLarge,
    #[error("Use a valid PNG, JPEG, WebP or GIF image up to 40 megapixels.")]
    Invalid,
    #[error("Could not save the image.")]
    Save(#[source] io::Error),
}

/// The directory of pasted images, made on the first one. Clones share it.
#[derive(Clone, Default)]
pub struct PasteImages(Arc<Mutex<Option<TempDir>>>);

impl PasteImages {
    /// Checks `body` is an image of `content_type` within the limits, saves
    /// it, and has it removed after its lifetime. Refused while the tmux
    /// the caller runs for is reached over ssh: the path would name a file
    /// on this machine, not the pane's.
    pub async fn paste(
        &self,
        content_type: &str,
        body: Vec<u8>,
    ) -> Result<PathBuf, PasteImageError> {
        if crate::session::ssh_target().is_some() {
            return Err(PasteImageError::Remote);
        }
        let format =
            ImageFormat::from_content_type(content_type).ok_or(PasteImageError::UnsupportedType)?;
        if body.len() > MAX_BYTES {
            return Err(PasteImageError::TooLarge);
        }
        if !format.accepts(&body) {
            return Err(PasteImageError::Invalid);
        }
        let store = self.clone();
        let path = tokio::task::spawn_blocking(move || store.save(&body, format))
            .await
            .map_err(|error| PasteImageError::Save(io::Error::other(error)))?
            .map_err(PasteImageError::Save)?;
        let expired = path.clone();
        tokio::spawn(async move {
            tokio::time::sleep(LIFETIME).await;
            let _ = tokio::fs::remove_file(expired).await;
        });
        Ok(path)
    }

    /// Removes the directory and every image in it; the next paste makes a
    /// new one. For a process that ends without dropping its state.
    pub fn clear(&self) {
        if let Ok(mut dir) = self.0.lock() {
            dir.take();
        }
    }

    /// Writes `body` to a new file, removing the oldest images first when
    /// the store is full.
    fn save(&self, body: &[u8], format: ImageFormat) -> io::Result<PathBuf> {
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
            .suffix(format.suffix())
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

#[cfg(test)]
mod tests;
