//! A watched session: everything a host keeps beside a session's monitor.
//!
//! The web server keeps one per session a browser watches, the desktop app
//! one per window. A host supplies only a [`Sink`], where an event goes, and
//! the [`super::Host`] policy the monitor loop runs under.

use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use tokio::sync::watch;

use super::bindings::{self, ConfigChange, ImageStore, KeyBindings};
use super::event::{ConnectionInfo, HostEvent};
use crate::control_mode::{MonitorCommand, MonitorCommandSender, StoredImage};
use crate::preview::{CallSlots, PreviewPages};
use crate::session_snapshot::{self as snapshot, SnapshotKeeper};
use crate::theme::ThemeSettings;
use crate::ui_layout::UiLayoutPayload;
use crate::{CommandError, PaneId};

/// The web's connection id, or the desktop's 0 (one client per window).
pub type ClientId = u64;

/// Where a session's events go.
pub trait Sink: Send + Sync + 'static {
    fn emit(&self, event: HostEvent);

    /// The theme settings were read afresh: what the host does with them
    /// besides telling its client (the desktop puts the window's blur and its
    /// two-finger slide where they say). No default, as with every host
    /// method: a host that does nothing says so.
    fn appearance(&self, settings: &ThemeSettings);
}

/// How long a command waits for a monitor that is still connecting. The
/// monitor's own connect gives tmux ten seconds to answer, so any shorter
/// wait refuses a command a connect still in progress would have served (a
/// page whose stream came back sends what was typed meanwhile at once).
pub const MONITOR_READY_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Clone)]
enum Link {
    /// The monitor loop is connecting, or about to go round again: wait.
    Connecting,
    Up(MonitorCommandSender),
    /// The loop has stopped, parked or given up: nothing to wait for.
    Down,
}

pub struct RuntimeConfig {
    pub session: String,
    /// The host's staged preview pages, and the scope this session's are
    /// kept under (the session name on the web, the window label on the
    /// desktop).
    pub preview: Arc<PreviewPages>,
    pub preview_scope: String,
    /// Whether a session about to be created is rebuilt from its snapshot:
    /// off for `tmuxy server --no-restore` and `TMUXY_NO_RESTORE=1`.
    pub restore: bool,
}

pub struct SessionRuntime {
    session: RwLock<String>,
    sink: Arc<dyn Sink>,
    link: watch::Sender<Link>,
    keeper: Arc<SnapshotKeeper>,
    images: RwLock<ImageStore>,
    bindings: Mutex<Option<KeyBindings>>,
    /// The last layout that resolved with a `ui.toml` that parses: what a
    /// file that stops parsing leaves in place, and what a new client is
    /// greeted with.
    ui_layout: Mutex<Option<UiLayoutPayload>>,
    sizes: Mutex<sizing::Sizes>,
    preview: Arc<PreviewPages>,
    /// The page-method calls each pane has in flight.
    call_slots: CallSlots,
    preview_scope: String,
    restore: bool,
    /// `TMUXY_NO_SNAPSHOT=1` turns the autosave off, read once here.
    autosave: bool,
    /// Whether the connection being made reaches tmux over ssh. Snapshots
    /// are kept on this machine by socket and session name, so a remote
    /// session saved there would overwrite, and be rebuilt from, the local
    /// session of the same name: a remote one is neither saved nor restored.
    remote: std::sync::atomic::AtomicBool,
}

impl SessionRuntime {
    pub fn new(config: RuntimeConfig, sink: Arc<dyn Sink>) -> Arc<Self> {
        let (link, _) = watch::channel(Link::Connecting);
        Arc::new(Self {
            session: RwLock::new(config.session),
            sink,
            link,
            keeper: Arc::new(SnapshotKeeper::new()),
            images: RwLock::new(ImageStore::default()),
            bindings: Mutex::new(None),
            ui_layout: Mutex::new(None),
            sizes: Mutex::new(sizing::Sizes::default()),
            preview: config.preview,
            call_slots: CallSlots::default(),
            preview_scope: config.preview_scope,
            restore: config.restore && !snapshot::restore_disabled(),
            autosave: !snapshot::autosave_disabled(),
            remote: std::sync::atomic::AtomicBool::new(false),
        })
    }

    pub fn session(&self) -> String {
        self.session
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Takes effect from the next connect (the desktop's `tmuxy connect`).
    pub fn set_session(&self, session: String) {
        *self.session.write().unwrap_or_else(|e| e.into_inner()) = session;
    }

    pub fn keeper(&self) -> &Arc<SnapshotKeeper> {
        &self.keeper
    }

    /// Read where the next connection goes. Called from inside the window's
    /// scope, before each attempt: the target is a task-local there, and a
    /// `tmuxy connect` may have pointed it elsewhere since the last one.
    pub(crate) fn note_target(&self) {
        let remote = crate::session::ssh_target().is_some();
        self.remote
            .store(remote, std::sync::atomic::Ordering::SeqCst);
    }

    fn remote(&self) -> bool {
        self.remote.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub(crate) fn restores(&self) -> bool {
        self.restore && !self.remote()
    }

    pub(crate) fn autosaves(&self) -> bool {
        self.autosave && !self.remote()
    }

    pub fn emit(&self, event: HostEvent) {
        self.sink.emit(event);
    }

    /// The monitor loop is about to connect: commands wait for it.
    pub fn set_connecting(&self) {
        self.link.send_replace(Link::Connecting);
    }

    /// Nothing is connecting (the loop stopped or parked, or the host never
    /// started one): commands are refused at once.
    pub fn set_down(&self) {
        self.link.send_replace(Link::Down);
    }

    /// The connection is up: commands go to `tx` from now on, and the
    /// session is sized to its clients — queued behind the attach's own
    /// resize to the control-mode PTY, so on a reconnect this is what brings
    /// a surviving session back to the viewport it was at. On the first
    /// connection the size waits for the policy, which only a running
    /// monitor can read (`learn_size_policy`).
    pub async fn connected(&self, tx: MonitorCommandSender) {
        self.link.send_replace(Link::Up(tx));
        self.apply_size().await;
    }

    /// The connection ended: what reached tmux on it is no longer what the
    /// session is.
    pub fn disconnected(&self) {
        self.link.send_replace(Link::Connecting);
        self.lock_sizes().sent = None;
    }

    /// The live command channel, without waiting for a connect.
    pub fn tx_now(&self) -> Option<MonitorCommandSender> {
        match &*self.link.borrow() {
            Link::Up(tx) => Some(tx.clone()),
            Link::Connecting | Link::Down => None,
        }
    }

    /// The command channel, waiting up to [`MONITOR_READY_TIMEOUT`] for a
    /// monitor that is still connecting; a monitor that has stopped is
    /// refused at once.
    pub async fn channel(&self) -> Result<MonitorCommandSender, CommandError> {
        let mut rx = self.link.subscribe();
        let ready = async {
            rx.wait_for(|link| !matches!(link, Link::Connecting))
                .await
                .map(|link| link.clone())
        };
        match tokio::time::timeout(MONITOR_READY_TIMEOUT, ready).await {
            Ok(Ok(Link::Up(tx))) => Ok(tx),
            Ok(_) => Err(CommandError::unavailable("No monitor connection available")),
            Err(_) => Err(CommandError::unavailable(
                "tmux monitor did not come up in time",
            )),
        }
    }

    /// Tell the monitor to end its connection (a detach, a switch of
    /// servers, a shutdown).
    pub async fn shut_down_connection(&self) {
        if let Some(tx) = self.tx_now() {
            if tx.send(MonitorCommand::Shutdown).await.is_err() {
                tracing::debug!(session = %self.session(), "the monitor was already gone");
            }
        }
    }

    /// Until the live connection has ended (`disconnected`, `set_down`):
    /// what a quit waits on after `shut_down_connection`.
    pub async fn connection_ended(&self) {
        let mut rx = self.link.subscribe();
        let _ = rx.wait_for(|link| !matches!(link, Link::Up(_))).await;
    }

    /// The bindings the monitor last read, which a new client is greeted
    /// with at no tmux round trip.
    pub fn bindings(&self) -> Option<KeyBindings> {
        self.bindings
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub async fn refresh_bindings(&self) {
        let Ok(tx) = self.channel().await else {
            return;
        };
        let bindings = KeyBindings::read(&tx).await;
        *self.bindings.lock().unwrap_or_else(|e| e.into_inner()) = Some(bindings.clone());
        self.emit(HostEvent::KeyBindings(bindings));
    }

    /// The theme settings, read afresh (a `source-file` can change them).
    /// The session is sized by the same read the clients scale by, and the
    /// host applies what it applies of them.
    pub async fn theme_settings(&self) -> Result<ThemeSettings, CommandError> {
        let tx = self.channel().await?;
        let settings = crate::theme::get_theme_settings(&tx).await?;
        self.set_size_policy(settings.appearance.size).await;
        self.sink.appearance(&settings);
        Ok(settings)
    }

    pub async fn push_theme_settings(&self) {
        match self.theme_settings().await {
            Ok(settings) => self.emit(HostEvent::ThemeSettings(Box::new(settings))),
            Err(e) => {
                tracing::warn!(session = %self.session(), error = %e, "could not read theme settings")
            }
        }
    }

    pub async fn push_config(&self) {
        self.refresh_bindings().await;
        self.push_theme_settings().await;
        self.push_ui_layout().await;
    }

    /// The user saved a file under the config dir. A saved `tmuxy.conf` gets
    /// what a client's own `source-file` gets.
    pub async fn config_changed(&self, change: ConfigChange) {
        match change {
            ConfigChange::Css => self.emit(HostEvent::CssChanged),
            ConfigChange::Ui => self.push_ui_layout().await,
            // `host::ui_exec` reads the pushed values once for every session.
            ConfigChange::Values => {}
            ConfigChange::Conf => {
                let Some(tx) = self.tx_now() else {
                    return;
                };
                match bindings::source_config(&tx).await {
                    Ok(()) => {
                        tracing::info!(session = %self.session(), "sourced the saved tmuxy.conf");
                        self.push_config().await;
                    }
                    Err(e) => {
                        tracing::warn!(session = %self.session(), error = %e, "could not source the saved tmuxy.conf");
                        // A refused file (`refuse_broken_config`) is the
                        // user's to fix, and they are looking at their
                        // editor, not at a log: why the save changed nothing
                        // goes to the app. Any other failure stays a log line.
                        if e.kind == crate::ErrorKind::Invalid {
                            self.emit(HostEvent::Error {
                                message: e.to_string(),
                            });
                        }
                    }
                }
            }
        }
    }

    /// What a client is greeted with: who it is, and the bindings and the
    /// layout when the monitor has read them (a client that got here first is sent them by
    /// the initial sync).
    pub fn greeting(&self, client: ClientId) -> Vec<HostEvent> {
        std::iter::once(HostEvent::ConnectionInfo(ConnectionInfo::for_client(
            client,
        )))
        .chain(self.bindings().map(HostEvent::KeyBindings))
        .chain(
            self.ui_layout()
                .map(|layout| HostEvent::UiLayout(Box::new(layout))),
        )
        .chain(
            Some(super::ui_exec::board().values())
                .filter(|values| !values.is_empty())
                .map(|values| HostEvent::UiValues(Box::new(values))),
        )
        .collect()
    }

    pub fn image(&self, pane: &PaneId, id: u32) -> Option<StoredImage> {
        self.images
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .get(pane, id)
            .cloned()
    }

    pub fn preview_pages(&self) -> &PreviewPages {
        &self.preview
    }

    pub fn call_slots(&self) -> &CallSlots {
        &self.call_slots
    }

    /// Save the session's snapshot now, as the autosave would after its
    /// debounce, before a host goes down. A session still being rebuilt is
    /// half of what its snapshot says: the snapshot it is being rebuilt FROM
    /// is the one to keep.
    pub async fn save_snapshot_now(&self, timeout: Duration) {
        if !self.autosaves() || self.keeper.restoring() {
            return;
        }
        let Some(tx) = self.tx_now() else {
            return;
        };
        let session = self.session();
        let dir = snapshot::default_dir();
        let save = snapshot::save_now(&session, &dir, &tx);
        if tokio::time::timeout(timeout, save).await.is_err() {
            tracing::warn!(%session, "the last snapshot timed out");
        }
    }

    /// What follows the monitor's own config sync: the session's size, which
    /// a client may be waiting on; the plugin keys, so the bindings read next
    /// include them; then everything a config sets.
    async fn after_initial_sync(&self) {
        self.learn_size_policy().await;
        if let Some(tx) = self.tx_now() {
            if let Err(e) = super::plugins::apply_plugin_keys(&tx).await {
                tracing::warn!(error = %e, "could not bind the plugin keys");
            }
            #[cfg(target_os = "linux")]
            if let Err(e) = clean_appimage_env(&tx).await {
                tracing::warn!(error = %e, "could not clean the AppImage's environment out of tmux");
            }
        }
        self.push_config().await;
    }
}

/// A tmux server an older tmuxy started from its AppImage still holds that
/// AppImage's environment, and so does every pane it opens. This one takes it
/// out of the server's global environment, so new panes start clean without
/// the server, and the sessions in it, having to go.
#[cfg(target_os = "linux")]
async fn clean_appimage_env(tx: &MonitorCommandSender) -> Result<(), crate::CommandError> {
    if crate::session::ssh_target().is_some() {
        return Ok(());
    }
    let env = crate::control_mode::query(tx, "show-environment -g").await?;
    let commands = crate::process::global_env_cleanup(&env);
    if !commands.is_empty() {
        tracing::info!(
            count = commands.len(),
            "cleaned an AppImage's environment out of tmux"
        );
    }
    for command in commands {
        crate::control_mode::run(tx, &command).await?;
    }
    Ok(())
}

mod emitter;
mod sizing;
mod ui_layout;

#[cfg(test)]
#[path = "runtime_tests.rs"]
mod tests;
