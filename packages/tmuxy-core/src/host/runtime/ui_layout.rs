//! The layout of the chrome (`crate::ui_layout`) a session pushes to its
//! clients, and the last good one it keeps.

use super::SessionRuntime;
use crate::host::HostEvent;
use crate::ui_layout::UiLayoutPayload;

impl SessionRuntime {
    /// The layout last pushed, for a new client.
    pub fn ui_layout(&self) -> Option<UiLayoutPayload> {
        self.ui_layout
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Read the layout's layers and push it to every client. A `ui.toml`
    /// that does not parse changes nothing: the last good layout stays (the
    /// one without it, when there was none), and the client is told why, as
    /// it is for a `tmuxy.conf` that does not parse.
    pub async fn push_ui_layout(&self) {
        let loaded =
            tokio::task::spawn_blocking(
                || crate::ui_layout::load(&crate::paths::Layout::current()),
            )
            .await
            .unwrap_or_default();
        for problem in &loaded.layout.problems {
            tracing::warn!(layer = problem.origin.label(), line = ?problem.line, "{}", problem.message);
        }
        let payload = {
            let mut last = self.ui_layout.lock().unwrap_or_else(|e| e.into_inner());
            match (&loaded.user_error, last.as_ref()) {
                (Some(_), Some(kept)) => kept.clone(),
                _ => {
                    let payload = loaded.layout.payload();
                    if loaded.user_error.is_none() {
                        *last = Some(payload.clone());
                    }
                    payload
                }
            }
        };
        if let Some(problem) = loaded.user_error {
            let line = problem.line.map(|l| format!(":{l}")).unwrap_or_default();
            self.emit(HostEvent::Error {
                message: format!(
                    "ui.toml{line}: {}; the layout is unchanged",
                    problem.message
                ),
            });
        }
        self.emit(HostEvent::UiLayout(Box::new(payload)));
    }
}
