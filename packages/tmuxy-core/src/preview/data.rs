//! The data file a page may be given: `tmuxy open page.html --data state.json`.
//!
//! The opener names the file in the pane's `@tmuxy-pane-preview-data`; the
//! page never does, and the client names only the pane. The resource rules
//! (inside the document's folder, no hidden name) do not apply: the file is
//! the opener's choice, so it may live in any folder.

use std::path::PathBuf;

use super::{read_capped, DocumentKind, WIDGET};
use crate::constants::tmux_options::{PANE_PREVIEW, PANE_PREVIEW_DATA, PANE_WIDGET};
use crate::control_mode::query;
use crate::control_mode::MonitorCommandSender;
use crate::{CommandError, PaneId};

use super::answer::PreviewData;

/// The largest data file a page is given.
pub const MAX_DATA_BYTES: u64 = 1024 * 1024;

/// The in-band query whose answer [`parse_data_authorisation`] reads.
pub(super) fn data_query(pane: &PaneId) -> String {
    [PANE_WIDGET, PANE_PREVIEW, PANE_PREVIEW_DATA]
        .map(|option| format!("display-message -p -t {pane} '#{{{option}}}'"))
        .join(" ; ")
}

/// Parse tmux's answer to [`data_query`]: the widget tag, the document and the
/// data file, one per line. The document must be an absolute HTML page and the
/// data file an absolute `.json` path.
pub fn parse_data_authorisation(answer: &str) -> Result<PathBuf, CommandError> {
    let mut lines = answer.lines();
    let widget = lines.next().unwrap_or("").trim();
    let document = lines.next().unwrap_or("").trim();
    let data = lines.next().unwrap_or("").trim();
    if widget != WIDGET || document.is_empty() {
        return Err(CommandError::forbidden(
            "this pane is not showing a preview",
        ));
    }
    let document = PathBuf::from(document);
    if !document.is_absolute() {
        return Err(CommandError::forbidden(
            "the preview's path is not absolute",
        ));
    }
    if DocumentKind::of(&document) != Some(DocumentKind::Html) {
        return Err(CommandError::forbidden("this pane's preview is not a page"));
    }
    if data.is_empty() {
        return Err(CommandError::forbidden("this preview has no data file"));
    }
    let data = PathBuf::from(data);
    if !data.is_absolute() {
        return Err(CommandError::forbidden(
            "the preview's data path is not absolute",
        ));
    }
    let is_json = data
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"));
    if !is_json {
        return Err(CommandError::forbidden("a data file is a .json file"));
    }
    Ok(data)
}

/// The data file's text, as it is on disk, once it is known to be UTF-8 and
/// JSON.
pub fn read_data(data: &std::path::Path) -> Result<PreviewData, CommandError> {
    let bytes = read_capped(data, MAX_DATA_BYTES)?;
    let json = String::from_utf8(bytes)
        .map_err(|_| CommandError::invalid(format!("{} is not UTF-8", data.display())))?;
    serde_json::from_str::<serde::de::IgnoredAny>(&json).map_err(|e| {
        CommandError::invalid(format!(
            "{} is not JSON: {e} (line {}, column {})",
            data.display(),
            e.line(),
            e.column()
        ))
    })?;
    Ok(PreviewData { json })
}

/// `read_preview_data`, as both transports answer it. Authorised by tmux on
/// every call, like `read_preview`.
pub async fn read_preview_data(
    tx: &MonitorCommandSender,
    pane: &PaneId,
) -> Result<PreviewData, CommandError> {
    super::refuse_remote()?;
    let answer = query(tx, &data_query(pane))
        .await
        .map_err(|e| e.context("Failed to read the pane's preview"))?;
    let data = parse_data_authorisation(&answer)?;
    tokio::task::spawn_blocking(move || read_data(&data))
        .await
        .map_err(|e| CommandError::unavailable(format!("preview data task failed: {e}")))?
}
