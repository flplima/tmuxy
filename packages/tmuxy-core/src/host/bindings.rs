use std::collections::HashMap;
use std::time::Duration;

use crate::control_mode::{query, run, MonitorCommandSender, StoredImage};
use crate::tmux_quote;
use crate::{CommandError, PaneId};

// ============================================
// Images
// ============================================

/// The most a single pane's images may hold in memory.
///
/// A backstop against a program that redraws a picture several times a second:
/// the same anchor, a new image id each time, so the placements stay at one
/// while the bytes behind them grow, and nothing else retires an image until
/// its pane goes away. Generous on purpose: a stream at 30KB a frame has room
/// for several hundred frames before the oldest is dropped.
pub const MAX_PANE_IMAGE_BYTES: usize = 24 * 1024 * 1024;

/// Decoded picture bytes keyed by `(pane id, image id)`, served back to the
/// client by `/api/images` (web) or the `tmuxyimg:` scheme (desktop).
#[derive(Debug, Default)]
pub struct ImageStore {
    pub(super) images: HashMap<(PaneId, u32), StoredImage>,
}

impl ImageStore {
    pub fn insert(&mut self, pane_id: &PaneId, images: Vec<(u32, StoredImage)>) {
        for (id, img) in images {
            self.images.insert((pane_id.clone(), id), img);
        }
        self.trim_pane(pane_id);
    }

    /// Only correct on a full state, the one update that names every live pane.
    pub fn retain_live_panes(&mut self, state: &crate::TmuxState) {
        let live: std::collections::HashSet<&PaneId> =
            state.panes.iter().map(|p| &p.tmux_id).collect();
        self.images.retain(|(pane_id, _), _| live.contains(pane_id));
    }

    pub fn get(&self, pane_id: &PaneId, id: u32) -> Option<&StoredImage> {
        self.images.get(&(pane_id.clone(), id))
    }

    /// Oldest by image id, which the core assigns increasing per pane, so the
    /// one dropped first is the one least likely to still be placed on screen.
    /// An image whose placement is live is only dropped if a pane is holding
    /// 24MB of newer images, in which case the alternative was unbounded
    /// growth.
    fn trim_pane(&mut self, pane_id: &PaneId) {
        let mut ids: Vec<(u32, usize)> = self
            .images
            .iter()
            .filter(|((pane, _), _)| pane == pane_id)
            .map(|((_, id), img)| (*id, img.data.len()))
            .collect();
        let mut total: usize = ids.iter().map(|(_, len)| *len).sum();
        if total <= MAX_PANE_IMAGE_BYTES {
            return;
        }
        ids.sort_unstable_by_key(|(id, _)| *id);
        for (id, len) in ids {
            if total <= MAX_PANE_IMAGE_BYTES {
                break;
            }
            if self.images.remove(&(pane_id.clone(), id)).is_some() {
                total = total.saturating_sub(len);
            }
        }
    }
}

// ============================================
// Key bindings
// ============================================

/// One binding of a key table, as `list-keys` prints it
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct KeyBinding {
    pub key: String,
    pub command: String,
    pub description: String,
    /// Whether this binding has the `-r` (repeat) flag.
    /// Repeat bindings auto-re-enter prefix mode after execution.
    #[serde(default)]
    pub repeat: bool,
}

pub(crate) fn parse_bindings(table: &str, output: &str) -> Vec<KeyBinding> {
    crate::list_keys::rows(output)
        .filter(|row| row.table == table)
        .map(|row| {
            let name = row.command.split(' ').next().unwrap_or_default();
            KeyBinding {
                key: row.key_name().to_string(),
                description: describe_binding(name, &row.command),
                command: row.command,
                repeat: row.repeat,
            }
        })
        .collect()
}

fn describe_binding(command_name: &str, command: &str) -> String {
    match command_name {
        "split-window" => {
            if command.contains("-h") {
                "Split pane vertically".to_string()
            } else {
                "Split pane horizontally".to_string()
            }
        }
        "resize-pane" => {
            if command.contains("-Z") {
                "Toggle pane fullscreen".to_string()
            } else {
                "Resize pane".to_string()
            }
        }
        "select-pane" => "Select pane".to_string(),
        "last-pane" => "Switch to last active pane".to_string(),
        "next-layout" => "Cycle through pane layouts".to_string(),
        "break-pane" => "Convert pane to window".to_string(),
        "copy-mode" => "Enter copy mode".to_string(),
        "command-prompt" => "Enter command mode".to_string(),
        "new-window" => "Create new window".to_string(),
        "kill-window" => "Close window".to_string(),
        "next-window" => "Next window".to_string(),
        "previous-window" => "Previous window".to_string(),
        "select-window" => "Select window".to_string(),
        _ => command.to_string(),
    }
}

/// The prefix key and the key tables, as the client's keyboard handling reads
/// them: the `keybindings` event's payload.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct KeyBindings {
    pub prefix_key: String,
    /// tmux's `repeat-time`: how long a `-r` binding keeps the prefix armed
    /// for the next repeat, in milliseconds.
    #[serde(default = "default_repeat_time_ms")]
    pub repeat_time_ms: u64,
    pub prefix_bindings: Vec<KeyBinding>,
    pub root_bindings: Vec<KeyBinding>,
    /// Every other table a binding can enter with `switch-client -T` — the
    /// sticky PANE and TAB modes among them — by name. tmux's own copy-mode
    /// tables are left out: copy mode is the client's.
    #[serde(default)]
    pub tables: std::collections::BTreeMap<String, Vec<KeyBinding>>,
}

const UNLISTED_TABLES: [&str; 4] = ["prefix", "root", "copy-mode", "copy-mode-vi"];

/// tmux's own prefix, for a server that answers nothing.
const DEFAULT_PREFIX: &str = "C-b";

/// tmux's own `repeat-time`, for a server that answers nothing.
const DEFAULT_REPEAT_TIME_MS: u64 = 500;

fn default_repeat_time_ms() -> u64 {
    DEFAULT_REPEAT_TIME_MS
}

impl KeyBindings {
    /// Read the live bindings in one round trip. A server that cannot answer
    /// yields tmux's defaults (prefix `C-b`, no tables) rather than an error:
    /// the client keeps working, and the next refresh corrects it.
    pub async fn read(tx: &MonitorCommandSender) -> Self {
        // Every table in one list: asking for a table by name is an error when
        // it does not exist, and an error ends the command list.
        match query(
            tx,
            "show-options -gv prefix ; show-options -gv repeat-time ; list-keys",
        )
        .await
        {
            Ok(output) => Self::parse(&output),
            Err(e) => {
                tracing::warn!(error = %e, "could not read key bindings");
                Self::parse("")
            }
        }
    }

    /// The answer to [`KeyBindings::read`]'s query: the option lines first
    /// (`show-options -gv`: the prefix, then the repeat time), then the
    /// tables as `list-keys` prints them, each line naming its own table.
    pub fn parse(output: &str) -> Self {
        let mut options = output
            .lines()
            .map(str::trim)
            .take_while(|line| !line.starts_with("bind-key"));
        let prefix_key = options
            .next()
            .filter(|p| !p.is_empty())
            .unwrap_or(DEFAULT_PREFIX)
            .to_string();
        let repeat_time_ms = options
            .next()
            .and_then(|ms| ms.parse().ok())
            .unwrap_or(DEFAULT_REPEAT_TIME_MS);
        let names: std::collections::BTreeSet<&str> = output
            .lines()
            .filter_map(|line| crate::list_keys::Row::parse(line).map(|row| row.table))
            .filter(|table| !UNLISTED_TABLES.contains(table))
            .collect();
        Self {
            prefix_key,
            repeat_time_ms,
            prefix_bindings: parse_bindings("prefix", output),
            root_bindings: parse_bindings("root", output),
            tables: names
                .into_iter()
                .map(|name| (name.to_string(), parse_bindings(name, output)))
                .collect(),
        }
    }
}

/// Whether a client command list sources a config anywhere in it, which may
/// change the prefix, the bindings, the theme and the appearance options — so
/// the host pushes fresh copies of each after it.
pub fn is_source_file(command: &str) -> bool {
    crate::tmux_command::parse(command).runs(&crate::tmux_command::SOURCE_FILE)
}

/// What a client sends to reload the config chain (Reload Config): the entry
/// file by the variable the file itself publishes
/// ([`crate::session::ENTRY_CONF_ENV`]), which tmux expands where nothing
/// stands between the client and tmux (the in-browser guests).
pub const SOURCE_ENTRY_CONF: &str = "source-file $TMUXY_ENTRY_CONF";

/// A client's `source-file` as a tmuxy process runs it, given the entry file
/// it has just rebuilt: [`SOURCE_ENTRY_CONF`] names that file by this
/// process's own path, since the variable is whichever process last sourced
/// a chain on the socket — another tmuxy with other config and state dirs (a
/// test's server beside the app) may have published its own. Any other
/// `source-file` is the client's to name, and runs as it came.
pub fn source_with_entry(command: String, entry: Option<&std::path::Path>) -> String {
    match entry {
        Some(entry) if command.trim() == SOURCE_ENTRY_CONF => {
            format!("source-file {}", tmux_quote(&entry.to_string_lossy()))
        }
        _ => command,
    }
}

/// How long to wait after a `source-file` before re-reading what it changed.
///
/// The reads ride the same connection as the `source-file`, so tmux answers
/// them after it and everything it ran inline. The wait covers what a config
/// starts in the background (`run-shell -b`, hooks).
pub const SOURCE_FILE_SETTLE: Duration = Duration::from_millis(200);

/// The caller then pushes what a config can change (the bindings, the theme
/// and appearance settings), exactly as it does after a client's `source-file`.
pub async fn source_config(tx: &MonitorCommandSender) -> Result<(), CommandError> {
    let Some(path) = crate::session::get_config_path() else {
        return Err(CommandError::unavailable(
            "no tmuxy config chain this server can read (not written, or the server is over SSH)",
        ));
    };
    refuse_broken_config().await?;
    run(
        tx,
        &format!("source-file {}", tmux_quote(&path.to_string_lossy())),
    )
    .await?;
    after_source_file(tx).await
}

/// Before the chain is sourced again on a running server: refused when the
/// user's part of it has a problem (`session::check_config`). The chain
/// starts by putting tmuxy's defaults back, so a file tmux then cannot read,
/// or reads only part of, would take the user's prefix and bindings out of
/// the session they are working in. The first connect is not asked: there is
/// no running config to keep.
pub(super) async fn refuse_broken_config() -> Result<(), CommandError> {
    let problems = tokio::task::spawn_blocking(|| {
        crate::session::reload_blockers(&crate::paths::Layout::current())
    })
    .await
    .unwrap_or_default();
    match crate::session::refusal(&problems) {
        Some(message) => Err(CommandError::invalid(message)),
        None => Ok(()),
    }
}

/// What follows every `source-file` of the config chain, the monitor's own
/// or a client's: the menu choices the file does not pin put back on top
/// (the defaults just reset them), the plugins re-read (the user's own
/// `tmuxy-plugin.toml` is config too, and the tables may have been reset
/// under the plugin keys), then a wait for it to settle.
pub(super) async fn after_source_file(tx: &MonitorCommandSender) -> Result<(), CommandError> {
    for cmd in crate::session::current_managed_state_commands() {
        run(tx, &cmd).await?;
    }
    super::plugins::reload_plugins(tx).await?;
    tokio::time::sleep(SOURCE_FILE_SETTLE).await;
    Ok(())
}

// ============================================
// The config directory
// ============================================

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConfigChange {
    /// A theme file or `custom.css`: clients re-fetch their stylesheets.
    Css,
    /// `tmuxy.conf`: the host sources it and pushes the settings it changed.
    Conf,
    /// `ui.toml` or the state file: the host pushes the layout again.
    Ui,
    /// The values `tmuxy ui set` pushed (`ui-values.json`).
    Values,
}

/// How often the config dir is looked at. A save shows within this.
pub const CONFIG_POLL: Duration = Duration::from_secs(1);

/// Runs forever: `on_change` is called once per poll for each kind of file
/// that changed since the last one. A poll of a few file stamps rather than a
/// native watcher, so both hosts behave the same on every platform.
pub async fn watch_config(mut on_change: impl FnMut(ConfigChange)) {
    let mut last = crate::session::config_stamps();
    let mut tick = tokio::time::interval(CONFIG_POLL);
    loop {
        tick.tick().await;
        let now = crate::session::config_stamps();
        if now.css != last.css {
            on_change(ConfigChange::Css);
        }
        if now.conf != last.conf {
            on_change(ConfigChange::Conf);
        }
        if now.ui != last.ui {
            on_change(ConfigChange::Ui);
        }
        if now.values != last.values {
            on_change(ConfigChange::Values);
        }
        last = now;
    }
}
