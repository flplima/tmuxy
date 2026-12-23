mod emitter;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tauri::AppHandle;
use tmuxy_core::control_mode::MonitorConfig;
use tmuxy_core::host::{self, Attempt, Ended, GaveUp, Host, HostEvent, SessionRuntime, Task};
use tmuxy_core::TmuxError;

use crate::windows::GuiWindow;

/// Where `tmuxy connect` points the app: a tmux socket, a session (created if
/// missing) and the ssh host, if any. Installed through
/// `tmuxy_core::session::set_connect_target`, which every tmux invocation —
/// the control-mode connection and the one-off reads — resolves from.
pub use tmuxy_core::session::ConnectTarget;

pub use emitter::{poll_connect_requests, TauriSink};

/// A window's monitor: its session's runtime (`tmuxy_core::host`), and what
/// the desktop decides around the loop — a pending reconnect, a detach.
#[derive(Clone)]
pub struct Monitor {
    pub runtime: Arc<SessionRuntime>,
    control: Arc<Control>,
}

#[derive(Default)]
struct Control {
    /// The target (and the group its session joins) a `tmuxy connect` moves
    /// this window to, applied at the top of the loop's next pass.
    pending: RwLock<Option<(ConnectTarget, Option<String>)>>,
    /// The user asked to step away: when the connection ends the loop parks
    /// rather than reconnects. Without it a detach is indistinguishable from
    /// a flap — the loop sees a healthy connection end and reattaches,
    /// putting the user straight back in the session they just left.
    detached: AtomicBool,
    /// The window is gone: the loop ends rather than reconnects. Without it a
    /// closed window's connection ending (its session killed) read as a flap,
    /// and the loop attached again — creating the session it had just lost,
    /// with a control client no window shows.
    closed: AtomicBool,
    /// What a parked loop waits on: a reconnect or a close wakes it.
    revive: tokio::sync::Notify,
}

impl Monitor {
    pub fn new(runtime: Arc<SessionRuntime>) -> Self {
        Self {
            runtime,
            control: Arc::default(),
        }
    }

    /// Move this window to `target` (its session joining `group`'s windows
    /// when set) on the next pass of its loop: the live connection is ended,
    /// a parked loop woken.
    async fn reconnect_to(&self, target: ConnectTarget, group: Option<String>) {
        *self
            .control
            .pending
            .write()
            .unwrap_or_else(|e| e.into_inner()) = Some((target, group));
        // Attaching somewhere is the end of being detached — without this the
        // loop would park again the moment the new connection ended.
        self.control.detached.store(false, Ordering::SeqCst);
        self.control.revive.notify_one();
        self.runtime.shut_down_connection().await;
    }

    /// The window closed: end the loop for good, and its client with it.
    /// The flag is set here, before anything can end the connection, so the
    /// loop sees it whichever way the end comes — the returned shutdown, or
    /// the session's kill.
    pub fn close(&self) -> impl std::future::Future<Output = ()> + Send + 'static {
        self.control.closed.store(true, Ordering::SeqCst);
        self.control.revive.notify_one();
        let runtime = Arc::clone(&self.runtime);
        async move { runtime.shut_down_connection().await }
    }

    fn closed(&self) -> bool {
        self.control.closed.load(Ordering::SeqCst)
    }

    pub async fn detach(&self) {
        self.control.detached.store(true, Ordering::SeqCst);
        self.runtime.shut_down_connection().await;
    }

    fn reconnect_pending(&self) -> bool {
        self.control
            .pending
            .read()
            .map(|g| g.is_some())
            .unwrap_or(false)
    }
}

/// Point a window at another tmux server. A window that chose its target on
/// its splash page (`windows/attach.rs`) moves alone: its target is its own.
/// From the first window the request is the app's, and every window on the
/// app's target moves with it — the first takes the target's session, window
/// `N` joins it as `<session>+N` — so none is left answering its one-off
/// reads from the new server while its client sits on the old one.
pub async fn request_reconnect(app: &AppHandle, from: &GuiWindow, target: ConnectTarget) {
    tracing::info!(
        window = %from.label,
        socket = %target.socket,
        session = %target.session,
        ssh = target.ssh.as_deref().unwrap_or("(local)"),
        "reconnecting"
    );
    if from.has_own_target() {
        if let Some(monitor) = &from.monitor {
            monitor.reconnect_to(target, None).await;
        }
        return;
    }
    for window in crate::windows::list_all(app) {
        let Some(monitor) = &window.monitor else {
            continue;
        };
        if window.has_own_target() {
            continue;
        }
        let (session, group) = if window.label == crate::windows::MAIN_LABEL {
            (target.session.clone(), None)
        } else {
            (
                format!("{}+{}", target.session, window.index),
                Some(target.session.clone()),
            )
        };
        let target = ConnectTarget {
            session,
            ..target.clone()
        };
        monitor.reconnect_to(target, group).await;
    }
}

/// Run one tmux command on a monitor's control-mode connection, dropping it if
/// that monitor is not connected. For the app's own housekeeping — a window
/// closing kills its session this way — where there is no client to report an
/// error to.
pub async fn run_on(monitor: &Monitor, command: &str) {
    if let Some(tx) = monitor.runtime.tx_now() {
        if let Err(e) = tmuxy_core::control_mode::run(&tx, command).await {
            tracing::warn!(error = %e, "housekeeping command not sent");
        }
    }
}

/// `group_target`, when set, names the session whose group the window's
/// session joins on the create path — a second GUI window shares every
/// window and pane with the first while keeping its own current window (see
/// `windows.rs`).
pub async fn start_monitoring_window(monitor: Monitor, group_target: Option<String>) {
    let session = monitor.runtime.session();
    let config = MonitorConfig {
        group_target,
        // The desktop's frames go to a webview in the same process, so it
        // can afford twice the web's rate during bulk output (~60fps); the
        // web's cross a network as JSON, to a phone as often as not.
        throttle_interval: Duration::from_millis(16),
        ..host::monitor_config(&session, true)
    };
    let runtime = Arc::clone(&monitor.runtime);
    let desktop = DesktopHost {
        monitor,
        config,
        parked: false,
    };
    host::supervise(desktop, runtime).await;
}

/// What the desktop app does around the monitor loop: it lives as long as
/// the window, parks instead of stopping, and follows `tmuxy connect` to
/// another server.
struct DesktopHost {
    monitor: Monitor,
    /// Retargeted in place by a `tmuxy connect` reconnect.
    config: MonitorConfig,
    /// Set after giving up, or after a detach. The loop stays alive and waits
    /// for a deliberate user reconnect rather than returning — returning left
    /// a reconnect request that nothing would ever read, so after a transient
    /// tmux flap the server picker silently did nothing until the app was
    /// relaunched.
    parked: bool,
}

impl Host for DesktopHost {
    async fn before_attempt(&mut self, _ever_ran: bool) -> Attempt {
        if self.monitor.closed() {
            return Attempt::Stop;
        }
        if self.parked {
            while !self.monitor.reconnect_pending() {
                self.monitor.control.revive.notified().await;
                if self.monitor.closed() {
                    return Attempt::Stop;
                }
            }
            self.parked = false;
            tracing::info!("reviving parked monitor for a user reconnect");
        }
        let pending = self
            .monitor
            .control
            .pending
            .write()
            .ok()
            .and_then(|mut g| g.take());
        if let Some((target, group)) = pending {
            // A window with a target of its own is pointed alone; the first
            // window's target is the app's, which every tmux call outside a
            // window's scope resolves.
            if !tmuxy_core::session::scoped::retarget(target.clone()) {
                tmuxy_core::session::set_connect_target(target.clone());
            }
            self.monitor.runtime.set_session(target.session.clone());
            self.config.session = target.session;
            self.config.group_target = group;
        }
        Attempt::Connect(self.config.clone())
    }

    /// The monitor creates the session itself, as `config` says.
    async fn create_session(&mut self, _config: &mut MonitorConfig) {}

    async fn connected(&mut self) -> bool {
        true
    }

    /// Every failure is counted: the desktop gives up only on the loop's own
    /// limit, and parks.
    async fn connect_failed(&mut self, _error: &TmuxError, _ever_ran: bool) -> bool {
        false
    }

    async fn ended(&mut self) -> Ended {
        // The window closed: straight back to `before_attempt`, which stops.
        if self.monitor.closed() {
            return Ended::Deliberate;
        }
        // The user detached. Park instead of reconnecting; the park already
        // waits for a deliberate reconnect, which is exactly the revival the
        // session switcher performs.
        if self.monitor.control.detached.load(Ordering::SeqCst) {
            tracing::info!("detached by request — parking");
            // Said from here rather than from tmux's `%exit`: a control client
            // that detaches ITSELF gets a bare `%exit` with no reason (tmux
            // 3.7c), and the loop has usually returned before it is read.
            self.monitor.runtime.emit(HostEvent::Detached {
                reason: Some("detached".to_string()),
            });
            self.parked = true;
            return Ended::Parked;
        }
        // A `tmuxy connect` request drops the connection deliberately (via
        // Shutdown): straight back to apply the new target.
        if self.monitor.reconnect_pending() {
            return Ended::Deliberate;
        }
        Ended::Judge
    }

    async fn gave_up(&mut self, message: String) -> GaveUp {
        self.monitor.runtime.emit(HostEvent::Fatal {
            message: message.clone(),
        });
        // "FATAL:" is what the smoke tests look for in the log file.
        tracing::error!("FATAL: {message}");
        self.parked = true;
        GaveUp::Park
    }

    async fn spawn(&self, task: Task) {
        // With the window's target: the task's reads are for its server.
        tauri::async_runtime::spawn(tmuxy_core::session::scoped::inherit(task));
    }

    async fn sleep(&self, duration: Duration) {
        tokio::time::sleep(duration).await;
    }
}

/// Every window's session: what the desktop serves, for `host::start` and
/// `host::save_final_snapshots`.
pub struct Windows(pub AppHandle);

impl Windows {
    /// Quitting: every window's monitor closed for good and waited for, so
    /// each gives its session's windows back to tmux before the app exits
    /// (M19). Closed rather than shut down (`host::let_go_of_sessions`, the
    /// web server's), or the loop would take the end for a flap and attach
    /// again.
    pub async fn close_all(&self) {
        let monitors: Vec<Monitor> = crate::windows::list_all(&self.0)
            .into_iter()
            .filter_map(|window| window.monitor)
            .collect();
        for monitor in &monitors {
            monitor.close().await;
        }
        let ended = async {
            for monitor in &monitors {
                monitor.runtime.connection_ended().await;
            }
        };
        if tokio::time::timeout(host::LET_GO_TIMEOUT, ended)
            .await
            .is_err()
        {
            tracing::warn!("a window's monitor did not let go in time; quitting anyway");
        }
    }
}

impl host::Sessions for Windows {
    async fn runtimes(&self) -> Vec<Arc<SessionRuntime>> {
        crate::windows::list_all(&self.0)
            .into_iter()
            .filter_map(|window| window.monitor.map(|m| Arc::clone(&m.runtime)))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tmuxy_core::host::RuntimeConfig;

    struct Nowhere;

    impl host::Sink for Nowhere {
        fn emit(&self, _event: HostEvent) {}

        fn appearance(&self, _settings: &tmuxy_core::theme::ThemeSettings) {}
    }

    fn desktop(parked: bool) -> DesktopHost {
        DesktopHost {
            monitor: Monitor::new(SessionRuntime::new(
                RuntimeConfig {
                    session: "tmuxy+2".to_string(),
                    preview: Arc::default(),
                    preview_scope: "win2".to_string(),
                    restore: false,
                },
                Arc::new(Nowhere),
            )),
            config: MonitorConfig::default(),
            parked,
        }
    }

    /// A closed window's connection ending — the window's own shutdown, or
    /// its session killed — stops the loop. Judged as a flap, the loop
    /// attached again and created the session it had just lost, with a
    /// control client no window showed.
    #[tokio::test]
    async fn a_closed_windows_monitor_stops_rather_than_attaching_again() {
        let mut host = desktop(false);
        assert!(matches!(
            host.before_attempt(true).await,
            Attempt::Connect(_)
        ));
        assert!(matches!(host.ended().await, Ended::Judge));

        // Not awaited: no connection is up to shut down, and the flag is set
        // on the call, before any end can reach the loop.
        drop(host.monitor.close());
        assert!(matches!(host.ended().await, Ended::Deliberate));
        assert!(matches!(host.before_attempt(true).await, Attempt::Stop));
    }

    /// A parked loop (detached, or given up) waits for a reconnect; a close
    /// wakes it to stop instead of leaving it waiting forever.
    #[tokio::test]
    async fn a_parked_monitor_stops_when_its_window_closes() {
        let mut host = desktop(true);
        let monitor = host.monitor.clone();
        let waiting = tokio::spawn(async move { host.before_attempt(true).await });
        tokio::task::yield_now().await;
        drop(monitor.close());
        let attempt = tokio::time::timeout(Duration::from_secs(5), waiting)
            .await
            .expect("the parked loop wakes")
            .expect("the loop's task runs");
        assert!(matches!(attempt, Attempt::Stop));
    }
}
