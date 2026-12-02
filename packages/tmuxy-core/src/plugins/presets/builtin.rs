//! The presets tmuxy ships, under the name `core`
//! (`tmuxy preset apply core:minimal`): layout files compiled in, with no
//! theme. They place only `core.` items, the unplaced ones
//! `ui.defaults.toml` defines among them.

use std::sync::LazyLock;

use super::super::manifest::Preset;
use crate::ui_layout;

/// The owner a built-in preset is named under.
pub const OWNER: &str = crate::plugins::CORE_NAME;

const FILES: &[(&str, &str, &str)] = &[
    (
        "minimal",
        "Minimal: no status line, a bare top bar",
        include_str!("../../../assets/presets/minimal.toml"),
    ),
    (
        "tmux-classic",
        "tmux classic: session, window list, host and clock in the status line",
        include_str!("../../../assets/presets/tmux-classic.toml"),
    ),
    (
        "cockpit",
        "Cockpit: inbox counts and pane state first, for watching agents",
        include_str!("../../../assets/presets/cockpit.toml"),
    ),
];

static PRESETS: LazyLock<Vec<Preset>> = LazyLock::new(|| {
    FILES
        .iter()
        .map(|(id, title, text)| Preset {
            id: (*id).to_string(),
            title: (*title).to_string(),
            file: format!("presets/{id}.toml"),
            theme: None,
            layout: ui_layout::parse(text).ok().map(|parsed| parsed.file),
        })
        .collect()
});

/// Every built-in preset, in the order `tmuxy preset list` shows them.
pub fn all() -> &'static [Preset] {
    &PRESETS
}

/// Each built-in file's text, by id: what a test checks parses clean.
pub fn sources() -> impl Iterator<Item = (&'static str, &'static str)> {
    FILES.iter().map(|(id, _, text)| (*id, *text))
}
