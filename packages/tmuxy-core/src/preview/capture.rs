//! What a pane shows as a page, for an agent that opened it and wants to
//! check it: the file as written, and its data file's value. The CLI's
//! `pane capture` and the MCP tools read through here, so the two cannot
//! disagree about which panes are pages or what may be read.
//!
//! Truth is on the host: the files are read from disk, the pane's facts from
//! tmux, and nothing asks the page. What a page draws with its own script
//! is not in it. A file is read only as the preview itself would read it
//! ([`read_document`], [`read_data`]): a regular file, a known extension, a
//! size cap, never a symlink.

use std::path::{Path, PathBuf};

use serde_json::Value;

use super::{parse_data_authorisation, read_data, read_document, Authorisation, WIDGET};
use crate::plugins::methods::PaneFacts;
use crate::CommandError;

/// A page pane as an agent reads it.
#[derive(Debug, Clone, PartialEq)]
pub struct PageCapture {
    /// The document's absolute path, as the pane names it.
    pub file: PathBuf,
    /// `markdown` or `html`.
    pub kind: &'static str,
    /// The document's text as written: no tags stripped, nothing rendered.
    pub text: String,
    /// The data file the page was opened with, when it has one.
    pub data_file: Option<PathBuf>,
    /// The data file's value: absent while the file is missing, too large or
    /// not JSON, which fails nothing.
    pub data: Option<Value>,
    /// The file a plugin's opener opened, which the page shows: the page's
    /// own file is the plugin's. Absent for a page no opener opened.
    pub source: Option<PathBuf>,
}

/// The document of a pane that is a page: its widget is `preview` and it
/// names an absolute document. Nothing is read, so this is the cheap test a
/// list of panes can make of each one; [`read_page`] decides whether the
/// file may be shown.
pub fn page_file(widget: &str, preview: &str) -> Option<PathBuf> {
    let file = Path::new(preview.trim());
    (widget.trim() == WIDGET && file.is_absolute()).then(|| file.to_path_buf())
}

/// The page `facts` names: `Ok(None)` for a pane that is not one (a
/// terminal, or a preview that has ended), an error for a page whose file
/// the preview itself could not show. Blocking: run it off the async workers.
pub fn read_page(facts: &PaneFacts<'_>) -> Result<Option<PageCapture>, CommandError> {
    let Some(file) = page_file(facts.widget, facts.preview) else {
        return Ok(None);
    };
    super::refuse_remote()?;
    let document = read_document(&Authorisation {
        document: file.clone(),
        net: false,
    })?;
    let data_file = parse_data_authorisation(&format!(
        "{}\n{}\n{}\n",
        facts.widget, facts.preview, facts.data
    ))
    .ok();
    let data = data_file
        .as_deref()
        .and_then(|path| read_data(path).ok())
        .and_then(|data| serde_json::from_str(&data.json).ok());
    Ok(Some(PageCapture {
        file,
        kind: document.kind,
        text: document.text,
        data_file,
        data,
        source: facts.source_file().map(Path::to_path_buf),
    }))
}

#[cfg(test)]
#[path = "capture_tests.rs"]
mod tests;
