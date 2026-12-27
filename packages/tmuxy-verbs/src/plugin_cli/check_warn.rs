//! What `tmuxy plugin check` warns about without failing: a theme that
//! reaches past the theme contract (docs/PLUGIN-API-THEMES.md), a
//! preset that places another plugin's items without depending on it.

use std::collections::BTreeSet;
use std::path::Path;

use tmuxy_core::plugins::manifest::Manifest;
use tmuxy_core::plugins::theme_contract::selector_warnings;
use tmuxy_core::ui_layout::{named_ids, CORE_PREFIX, USER_PREFIX};

pub(super) fn warnings(dir: &Path, m: &Manifest) -> Vec<String> {
    let mut out = Vec::new();
    for theme in &m.themes {
        let Ok(css) = std::fs::read_to_string(dir.join(&theme.file)) else {
            out.push(format!("{}: cannot be read", theme.file));
            continue;
        };
        for (line, what) in selector_warnings(&css) {
            out.push(format!(
                "{}:{line}: `{what}` is not in the theme contract (docs/PLUGIN-API-THEMES.md); it may change in any release",
                theme.file
            ));
        }
    }
    let known: BTreeSet<String> = [CORE_PREFIX, USER_PREFIX]
        .iter()
        .map(|p| p.trim_end_matches('.').to_string())
        .chain(std::iter::once(m.name.clone()))
        .chain(m.depends.iter().map(|d| d.name.clone()))
        .collect();
    for preset in &m.presets {
        let Some(layout) = &preset.layout else {
            continue;
        };
        let ids = layout
            .areas
            .values()
            .flat_map(named_ids)
            .chain(layout.items.keys().map(String::as_str));
        let strangers: BTreeSet<&str> = ids
            .filter_map(|id| id.split_once('.').map(|(prefix, _)| prefix))
            .filter(|prefix| !known.contains(*prefix))
            .collect();
        for prefix in strangers {
            out.push(format!(
                "{}: places plugin `{prefix}`'s items; add it to `depends`, or they are skipped where it is not installed",
                preset.file
            ));
        }
    }
    out
}
