//! A manifest's `[[layouts]]`.

use std::collections::HashSet;

use serde::Deserialize;
use toml::Spanned;

use super::report::Report;
use super::sections::LayoutEntry;
use super::{is_label, is_valid_name};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawLayout {
    id: Spanned<String>,
    title: Spanned<String>,
    file: Spanned<String>,
}

pub(super) fn layouts(raw: Vec<Spanned<RawLayout>>, report: &mut Report<'_>) -> Vec<LayoutEntry> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raw {
        let layout = raw.into_inner();
        let id = layout.id.get_ref().clone();
        if !is_valid_name(&id) || !seen.insert(id.clone()) {
            report.at(
                layout.id.span(),
                format!("layout id {id:?} is malformed or declared twice"),
            );
        }
        let title = layout.title.get_ref().clone();
        if !is_label(&title) {
            report.at(layout.title.span(), "title must be one line of text");
        }
        let file = layout.file.get_ref().clone();
        let inside = std::path::Path::new(&file)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)));
        if !inside || !file.ends_with(".wasm") {
            report.at(
                layout.file.span(),
                format!("file {file:?}: a .wasm file inside the plugin"),
            );
        }
        out.push(LayoutEntry { id, title, file });
    }
    out
}
