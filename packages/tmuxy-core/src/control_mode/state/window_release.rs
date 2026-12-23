//! Giving the windows back to tmux on a clean shutdown: what
//! `window_setup` (`window_state.rs`) set, unset again (M19).

use super::*;
use crate::WindowId;

impl StateAggregator {
    /// Every window set up on this connection given back to tmux
    /// (`window_release`), one line each, by window number: a window closed
    /// meanwhile fails its own line alone.
    pub fn window_release_commands(&self) -> Vec<String> {
        let mut ids: Vec<&WindowId> = self.window_setup.keys().collect();
        ids.sort_by_key(|id| id.number());
        ids.into_iter().map(window_release).collect()
    }
}

/// The window options of `window_setup` a release unsets: all but
/// `pane-border-status` and its format. Taking a tab's border row away makes
/// its panes a row taller there and then, and the next attach a row shorter
/// again, so every program in them would be told of two resizes each time a
/// browser is closed and opened.
const RELEASED_OPTIONS: [&str; 3] = ["window-size", "aggressive-resize", "allow-rename"];

/// The window `id` given back to tmux: each option unset on it (`-u`), so
/// the user's own value (their global, tmux's default) applies again and a
/// plain client sizes the window to its terminal (M19). One line, so the
/// window is never left half released. `allow-passthrough` is `-q` as in
/// the setup: tmux 3.2 has no such option.
fn window_release(id: &WindowId) -> String {
    RELEASED_OPTIONS
        .iter()
        .map(|option| format!("set-option -wu -t {id} {option}"))
        .chain([format!("set-option -wqu -t {id} allow-passthrough")])
        .collect::<Vec<_>>()
        .join(" ; ")
}
