//! Host start-up and shut-down, written once: what every host runs beside
//! the sessions it serves. A host supplies only [`Sessions`], the runtimes it
//! serves now, and runs the returned work however it runs its background work.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use super::bindings::watch_config;
use super::{socket_watch, ui_exec, SessionRuntime};

/// The sessions a host serves.
pub trait Sessions: Send + Sync + 'static {
    /// Every runtime the host serves now.
    fn runtimes(&self) -> impl Future<Output = Vec<Arc<SessionRuntime>>> + Send;
}

pub struct Started<F> {
    /// Every pane on the socket, read once for everything that follows them
    /// (the agent-dialog correction, the web's push).
    pub panes: socket_watch::Rows,
    /// The socket watch, the config watch, the layout's `exec` items and the
    /// diff's turn watch, until
    /// dropped: a saved stylesheet is announced to every client, a saved
    /// `tmuxy.conf` sourced into every session.
    pub background: F,
}

/// Start the trace (gated per docs/TRACING.md: `trace` is the `--trace`
/// flag, `dev` a dev build), and hand back the background work.
pub fn start<S: Sessions>(
    sessions: Arc<S>,
    trace: Option<Option<String>>,
    dev: bool,
) -> Started<impl Future<Output = ()> + Send + 'static> {
    crate::trace::init(trace, dev);
    let (panes_tx, panes) = socket_watch::channel();
    let background = async move {
        let (changes_tx, changes) = tokio::sync::mpsc::unbounded_channel();
        let values = ui_exec::serve(Arc::clone(&sessions), changes);
        let config = watch_config(move |change| {
            let _ = changes_tx.send(change);
            let sessions = Arc::clone(&sessions);
            tokio::spawn(async move {
                for runtime in sessions.runtimes().await {
                    runtime.config_changed(change).await;
                }
            });
        });
        tokio::join!(socket_watch::run(panes_tx), config, values);
    };
    Started { panes, background }
}

/// How long the last snapshot of a session may take before shutting down
/// goes on without it.
pub const FINAL_SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(3);

/// The last snapshot of every session, before the host goes down: a graceful
/// shutdown is the common way a machine goes down, and the autosave's
/// debounce may be holding the final change.
pub async fn save_final_snapshots<S: Sessions>(sessions: &S) {
    for runtime in sessions.runtimes().await {
        runtime.save_snapshot_now(FINAL_SNAPSHOT_TIMEOUT).await;
    }
}

/// How long quitting waits for every monitor to give its windows back and
/// detach (`let_go_of_sessions`): each one's wait for the attach lock, its
/// release and its detach are bounded on their own, and this bounds them all.
pub const LET_GO_TIMEOUT: Duration = Duration::from_secs(8);

/// Every session's monitor told to end its connection, and waited for: each
/// gives its windows back to tmux before it detaches, when no other tmuxy
/// shows them (M19), so a plain `tmux attach` after the quit sizes them to
/// its terminal. The host stops reconnecting first (its shutdown flag).
/// Without this, the process exit drops the control-mode PTY and tmux
/// detaches the client with the windows still sized by tmuxy, as a crash
/// still does.
pub async fn let_go_of_sessions<S: Sessions>(sessions: &S) {
    let runtimes = sessions.runtimes().await;
    for runtime in &runtimes {
        runtime.shut_down_connection().await;
    }
    let ended = async {
        for runtime in &runtimes {
            runtime.connection_ended().await;
        }
    };
    if tokio::time::timeout(LET_GO_TIMEOUT, ended).await.is_err() {
        tracing::warn!("a monitor did not let go in time; quitting anyway");
    }
}
