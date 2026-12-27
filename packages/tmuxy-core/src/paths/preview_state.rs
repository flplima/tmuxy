//! The state a pane's preview keeps beside its message log: the lock a page's
//! method call holds while it runs.

use std::path::PathBuf;

use super::{File, Layout};

pub const PREVIEW_MESSAGES: File = File::state(
    "preview-messages/",
    false,
    "A preview pane's message log (`tmuxy pane listen`) and the lock a method call holds, per tmux server and pane.",
);

impl Layout {
    /// The lock `tmuxy pane call` holds while it runs a method of the preview
    /// in `pane` of the tmux server at `socket` (its path): one call at a
    /// time. Named as the preview's own log is (`preview_message_log` in the
    /// CLI's `_lib`): the socket path whole, `%` and `/` escaped.
    pub fn pane_call_lock(&self, socket: &str, pane: &str) -> PathBuf {
        let key = socket.replace('%', "%25").replace('/', "%2F");
        self.path(&PREVIEW_MESSAGES)
            .join(format!("{key}.{}.call.lock", pane.trim_start_matches('%')))
    }
}
