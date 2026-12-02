//! The layout of the chrome (`crate::ui_layout`) a session pushes to its
//! clients, and the last good one it keeps.

use super::SessionRuntime;
use crate::host::HostEvent;
use crate::ui_layout::{Loaded, UiLayoutPayload};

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
        let loaded = tokio::task::spawn_blocking(|| {
            crate::plugins::ui::load(&crate::paths::Layout::current())
        })
        .await
        .unwrap_or_default();
        for problem in &loaded.layout.problems {
            tracing::warn!(layer = problem.origin.label(), line = ?problem.line, "{}", problem.message);
        }
        let payload = {
            let mut last = self.ui_layout.lock().unwrap_or_else(|e| e.into_inner());
            layout_to_push(&loaded, &mut last)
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

/// What to push for `loaded`: its layout, kept in `last` as the last good
/// one; or, while `ui.toml` does not parse, the last good one (the layout
/// without `ui.toml` when there is none yet).
fn layout_to_push(loaded: &Loaded, last: &mut Option<UiLayoutPayload>) -> UiLayoutPayload {
    match (&loaded.user_error, last.as_ref()) {
        (Some(_), Some(kept)) => kept.clone(),
        (error, _) => {
            let payload = loaded.layout.payload();
            if error.is_none() {
                *last = Some(payload.clone());
            }
            payload
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ui_layout::{parse, resolve, Layer, Origin, Problem, DEFAULTS_TOML};

    fn loaded(user: Option<&str>, user_error: bool) -> Loaded {
        let layer = |origin, text: &str| {
            let parsed = parse(text).unwrap_or_default();
            Layer {
                origin,
                file: parsed.file,
                lines: parsed.lines,
            }
        };
        let mut layers = vec![layer(Origin::Defaults, DEFAULTS_TOML)];
        layers.extend(user.map(|text| layer(Origin::User, text)));
        Loaded {
            layout: resolve(&layers),
            user_error: user_error.then(|| Problem {
                line: Some(2),
                message: "expected `]`".into(),
            }),
            ..Loaded::default()
        }
    }

    #[test]
    fn a_ui_toml_that_does_not_parse_keeps_the_last_good_layout() {
        let mut last = None;
        let first = layout_to_push(&loaded(None, true), &mut last);
        assert!(last.is_none(), "a broken file is never the last good one");
        assert_eq!(
            first.areas["status.right"],
            [
                "core.status.inbox",
                "core.status.host",
                "core.status.session"
            ],
            "with none yet, the layout without ui.toml"
        );

        let good = "[areas.\"status.right\"]\nitems = [\"core.status.session\"]\n";
        let pushed = layout_to_push(&loaded(Some(good), false), &mut last);
        assert_eq!(pushed.areas["status.right"], ["core.status.session"]);

        let kept = layout_to_push(&loaded(None, true), &mut last);
        assert_eq!(kept, pushed, "the last good layout stays");
    }
}
