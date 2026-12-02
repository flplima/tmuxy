use std::path::{Path, PathBuf};
use tracing::{info, warn};

use crate::paths::{self, Layout};

/// Shipped defaults: tmuxy's taste (prefix, status line, bindings, the
/// `@tmuxy-*` appearance options). Mirrored to the data dir on every launch,
/// so a new default reaches everyone with no merge work.
pub(super) const DEFAULT_DEFAULTS_CONF: &str = include_str!("../../assets/tmuxy.defaults.conf");

/// The settings tmuxy cannot work without — command-aliases plus the handful of
/// tmux options the renderer, the scrollback and the session lifetime depend on.
/// Mirrored like the defaults, and sourced first and last in the chain
/// ([`entry_conf`]): first so the aliases exist before anything binds to them,
/// last so no config can take the app apart.
pub(super) const DEFAULT_ESSENTIALS_CONF: &str = include_str!("../../assets/tmuxy.essentials.conf");

/// The starter `tmuxy.conf`: comments and examples only, since tmuxy sources
/// its own layers around the user's file. Written to the config dir on the
/// first run, and mirrored to the data dir as `tmuxy.conf.example` for
/// `tmuxy config init`.
pub(super) const DEFAULT_USER_CONF: &str = include_str!("../../assets/tmuxy.conf");

/// The default layout of the chrome (`crate::ui_layout`): every area, and
/// the items of each surface that has moved to the layout. Mirrored to the
/// data dir as `ui.defaults.toml`, for the user to read beside `ui.toml`.
pub const DEFAULT_UI_LAYOUT: &str = include_str!("../../assets/ui.defaults.toml");

/// The guide to personalizing tmuxy: every file, who owns it, where it lives,
/// every option. Mirrored to the data dir as `README.md`.
const CONFIG_README: &str = include_str!("../../assets/config-README.md");

/// The tmux global environment variable naming the data dir (it lives with
/// the paths it names).
pub use crate::paths::DATA_DIR_ENV;

/// The tmux global environment variable naming the entry file, set beside
/// [`DATA_DIR_ENV`]: what a client's Reload Config sources
/// (`host::SOURCE_ENTRY_CONF`) where no tmuxy process stands between it
/// and tmux (the in-browser guests). A tmuxy process sources its own path.
pub const ENTRY_CONF_ENV: &str = "TMUXY_ENTRY_CONF";

/// The global tmux option naming the bundled CLI (`<data>/bin/tmuxy-cli`),
/// set beside [`DATA_DIR_ENV`] for a command that must reach the CLI with no
/// `$` or quote in it: a plugin key (`plugins::keys::binding_command`), whose
/// text the client reads back from `list-keys` and runs. tmux before 3.5
/// prints a `$` there in a form that does not parse back to itself, so the
/// command names the CLI as `#{q:@tmuxy-cli}`, a format `run-shell` expands
/// and shell-quotes when the key is pressed.
pub const CLI_OPTION: &str = "@tmuxy-cli";

/// The global tmux option naming the config directory of the app that
/// configured this tmux server. A send reads the user's permissions file from
/// it (`tmuxy-verbs/src/permissions_file.rs`): the caller's own environment
/// (`XDG_CONFIG_HOME`) would let the caller choose a directory with no rules.
pub const CONFIG_DIR_OPTION: &str = "@tmuxy-config-dir";

/// The tmux binary this process resolved ([`super::tmux_path`]), set beside
/// [`DATA_DIR_ENV`] so a script tmux runs drives the same tmux — a GUI app's
/// PATH may not have it, and a side-installed one would otherwise be passed
/// over for whatever `tmux` the script's PATH finds first.
pub const TMUX_BIN_ENV: &str = "TMUX_BIN";

/// The variable a program reads to find the browser to open a URL in
/// (Claude Code, `gh`, Python's `webbrowser`). Set in tmux's global
/// environment by the entry file, so every pane created afterwards opens a
/// URL through tmuxy (the `browser` script) in the user's browser, not on
/// the machine the pane runs on. Not set on the user's own tmux server
/// ([`adopted_conf`]), whose panes are shared with ordinary terminals.
pub const BROWSER_ENV: &str = "BROWSER";

/// The script [`BROWSER_ENV`] names, under the data dir's `bin/tmuxy/`.
const BROWSER_SCRIPT: &str = "browser";

pub(super) fn is_symlink(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

/// Write a file the app mirrors into the data dir, unless it is a symlink.
///
/// The symlink check is the devcontainer workflow: the data dir's confs are
/// symlinked to the repo's checked-in copies so an edit there is live, and
/// writing through the link would rewrite the repo. The file is replaced, not
/// written in place — a new file renamed over the old — so a link is never
/// followed and a reader never sees half a file, and it is left read-only
/// (executable for a script), which is the generated mark a header cannot be.
pub(super) fn write_generated(path: &Path, contents: &str, executable: bool) {
    if is_symlink(path) {
        return;
    }
    if std::fs::read_to_string(path).is_ok_and(|existing| existing == contents) {
        return;
    }
    let mode = if executable { 0o555 } else { 0o444 };
    let written = crate::private_files::replace_with_mode(path, contents.as_bytes(), mode);
    match written {
        Ok(()) => info!(?path, "refreshed a generated file"),
        Err(e) => warn!(?path, error = %e, "could not write a generated file"),
    }
}

/// The header of every generated `.conf` in the data dir. The same for every
/// process that shares the data dir, whatever its config dir, so two of them
/// do not take turns rewriting the mirror.
const CONF_HEADER: &str =
    "# Generated by tmuxy and rewritten on every launch: an edit here is lost.\n\
     # Your overrides go in tmuxy.conf in your config dir (~/.config/tmuxy);\n\
     # `tmuxy config paths` lists every file.\n\n";

/// Mirror the shipped config into the data dir, write the starter
/// `tmuxy.conf` on the very first run, and build the chain. Returns the entry
/// file tmux is started with.
///
/// The config dir is the user's: past the first run nothing here writes to
/// it, so it can be a symlink into a dotfiles repo.
pub fn ensure_config() -> PathBuf {
    ensure_config_in(&Layout::current())
}

pub(super) fn ensure_config_in(layout: &Layout) -> PathBuf {
    let first_run = std::fs::symlink_metadata(&layout.config).is_err();

    if let Err(e) = std::fs::create_dir_all(&layout.data) {
        warn!(dir = ?layout.data, error = %e, "could not create the data dir");
    }
    let header = CONF_HEADER;
    write_generated(
        &layout.path(&paths::DEFAULTS_CONF),
        &format!("{header}{DEFAULT_DEFAULTS_CONF}"),
        false,
    );
    write_generated(
        &layout.path(&paths::ESSENTIALS_CONF),
        &format!("{header}{DEFAULT_ESSENTIALS_CONF}"),
        false,
    );
    write_generated(
        &layout.path(&paths::UI_DEFAULTS),
        &format!("{header}{}", DEFAULT_UI_LAYOUT),
        false,
    );
    write_generated(
        &layout.path(&paths::EXAMPLE_CONF),
        &format!("{header}{DEFAULT_USER_CONF}"),
        false,
    );
    write_generated(
        &layout.path(&paths::README),
        &format!(
            "<!-- Generated by tmuxy and rewritten on every launch: an edit here is lost. -->\n\n{CONFIG_README}"
        ),
        false,
    );

    if first_run {
        write_starter(layout);
    }
    write_entry(layout)
}

/// The starter `tmuxy.conf`, on the first run only: the config dir did not
/// exist at all — not even as a symlink, dangling or not, which is a
/// dotfiles checkout that is the user's to fill. A user who deletes the file
/// later gets tmuxy's defaults, not the file back.
fn write_starter(layout: &Layout) {
    let path = layout.user_conf();
    if let Err(e) = std::fs::create_dir_all(&layout.config) {
        warn!(dir = ?layout.config, error = %e, "could not create the config dir");
        return;
    }
    if std::fs::symlink_metadata(&path).is_ok() {
        return;
    }
    match crate::atomic_write::write_atomic(&path, DEFAULT_USER_CONF) {
        Ok(()) => info!(?path, "created tmuxy.conf"),
        Err(e) => warn!(?path, error = %e, "could not write the starter tmuxy.conf"),
    }
}

/// `tmuxy config init`: the starter `tmuxy.conf` into the config dir, and
/// where it went. Refused when a file is there — a dangling link too, which
/// is a dotfiles checkout not cloned yet, and writing through it would create
/// a file in the user's repo.
pub fn init_user_conf(layout: &Layout) -> Result<PathBuf, String> {
    let path = layout.user_conf();
    if std::fs::symlink_metadata(&path).is_ok() {
        return Err(format!(
            "{} already exists; not overwriting it",
            path.display()
        ));
    }
    let mut dir = std::fs::DirBuilder::new();
    dir.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        dir.mode(0o700);
    }
    dir.create(&layout.config)
        .map_err(|e| format!("cannot create {}: {e}", layout.config.display()))?;
    crate::private_files::write(&path, DEFAULT_USER_CONF)
        .map_err(|e| format!("cannot write {}: {e}", path.display()))?;
    Ok(path)
}

/// The chain, in order, after the two paths it publishes ([`DATA_DIR_ENV`],
/// [`ENTRY_CONF_ENV`]) and [`BROWSER_ENV`] — first, because tmux expands `$TMUXY_DATA_DIR` in an
/// alias when a binding names it, and a file is parsed when it is sourced:
///
/// 1. `tmuxy.essentials.conf` — the command-aliases every binding resolves
///    through, so they exist before anything binds to them.
/// 2. `tmuxy.defaults.conf` — tmuxy's taste.
/// 3. `~/.tmux.conf`, when the user opted in (`use-tmux-conf`).
/// 4. The user's `tmuxy.conf` — their overrides, after `~/.tmux.conf` so the
///    tmuxy-specific file has the last word on taste.
/// 5. `tmuxy.essentials.conf` again — so no config can take the app apart.
fn entry_conf(layout: &Layout, use_tmux_conf: bool, user: &Path, tmux: &str) -> String {
    let quote = |path: &Path| crate::tmux_quote(&path.to_string_lossy());
    let essentials = quote(&layout.path(&paths::ESSENTIALS_CONF));
    let tmux_conf = if use_tmux_conf {
        format!(
            "source-file -q {}\n",
            quote(&layout.home.join(".tmux.conf"))
        )
    } else {
        "# ~/.tmux.conf is not read: `tmuxy config use-tmux-conf on` sources it here.\n".to_string()
    };
    format!(
        "{preamble}\
         # A program in a pane opens a URL in the browser of whoever uses tmuxy.\n\
         set-environment -g {BROWSER_ENV} {browser}\n\
         # The chain tmux is started with and every reload sources, in order.\n\
         source-file {essentials}\n\
         source-file {defaults}\n\
         {tmux_conf}\
         source-file -q {user}\n\
         source-file {essentials}\n",
        preamble = conf_preamble(layout, &layout.entry_conf(), tmux),
        browser = quote(&layout.scripts().join(BROWSER_SCRIPT)),
        defaults = quote(&layout.path(&paths::DEFAULTS_CONF)),
        user = quote(user),
    )
}

/// What a chain file says before it sources anything: where the scripts and
/// the chain file itself (`chain`) are, for the commands that name them.
fn conf_preamble(layout: &Layout, chain: &Path, tmux: &str) -> String {
    let quote = |path: &Path| crate::tmux_quote(&path.to_string_lossy());
    format!(
        "{header}\
         # Where the scripts and this file are, for the commands that name them.\n\
         set-environment -g {DATA_DIR_ENV} {data}\n\
         set-environment -g {ENTRY_CONF_ENV} {chain}\n\
         set-option -g {CLI_OPTION} {cli}\n\
         set-environment -g {TMUX_BIN_ENV} {tmux}\n\
         set-option -g {CONFIG_DIR_OPTION} {config}\n",
        header = CONF_HEADER,
        data = quote(&layout.data),
        chain = quote(chain),
        cli = quote(&layout.cli()),
        tmux = crate::tmux_quote(tmux),
        config = quote(&layout.config),
    )
}

/// The chain for the user's OWN tmux server ([`super::USERS_OWN_SOCKET`]),
/// when the app is pointed at it: the essentials and nothing else.
///
/// `source-file` is server-global, and the rest of the chain is tmuxy's taste
/// (prefix `C-a`, its status line, its key tables). Sourced there it would
/// rebind the prefix for every ordinary terminal attached to that server,
/// which is somebody's day of work. The essentials are the command-aliases
/// and the few options tmuxy stops working without. A reload sources this
/// file again, since it is the one the server is told is its chain.
pub(super) fn adopted_conf(layout: &Layout, tmux: &str) -> String {
    format!(
        "{preamble}\
         # Your own tmux server: only what tmuxy cannot work without.\n\
         source-file {essentials}\n",
        preamble = conf_preamble(layout, &layout.adopted_conf(), tmux),
        essentials = crate::tmux_quote(&layout.path(&paths::ESSENTIALS_CONF).to_string_lossy()),
    )
}

/// The entry file for a machine tmuxy itself never starts on, a browser
/// guest's image, whose tmux is `tmux` on its PATH: the same chain, built
/// from the user's file as it stands, so the guest cannot drift from it.
pub fn guest_entry_conf(layout: &Layout) -> String {
    entry_conf(layout, false, &layout.user_conf(), "tmux")
}

fn write_entry(layout: &Layout) -> PathBuf {
    if let Err(e) = std::fs::create_dir_all(&layout.state) {
        warn!(dir = ?layout.state, error = %e, "could not create the state dir");
    }
    let use_tmux_conf = super::state::read_managed_state_in(layout)
        .use_tmux_conf
        .unwrap_or(false);
    let path = layout.entry_conf();
    write_generated(
        &path,
        &entry_conf(
            layout,
            use_tmux_conf,
            &layout.user_conf(),
            super::tmux_path(),
        ),
        false,
    );
    path
}

fn write_adopted(layout: &Layout) -> PathBuf {
    if let Err(e) = std::fs::create_dir_all(&layout.state) {
        warn!(dir = ?layout.state, error = %e, "could not create the state dir");
    }
    let path = layout.adopted_conf();
    write_generated(&path, &adopted_conf(layout, super::tmux_path()), false);
    path
}

/// The chain file the monitor sources on every connect and reload: the one
/// for the user's own tmux server ([`adopted_conf`]) when the app is on it,
/// else the entry file below.
///
/// The entry file tmux is started with (`-f`) and the monitor sources on
/// every connect and reload, rebuilt first so it follows the user's file and
/// the `use-tmux-conf` choice. `None` when it could not be written, and over
/// SSH ([`super::ssh_target`]): the path is this machine's, and the remote
/// tmux answers a `source-file` of it with `No such file or directory` (or
/// reads whatever file has that path over there). Every caller that hands
/// the config to tmux asks here, so none of them repeats that check.
pub fn get_config_path() -> Option<PathBuf> {
    if super::ssh_target().is_some() {
        return None;
    }
    let layout = Layout::current();
    let path = if super::on_users_own_server() {
        write_adopted(&layout)
    } else {
        write_entry(&layout)
    };
    path.exists().then_some(path)
}

/// What `tmuxy config reload` does: touch the marker ([`paths::RELOAD_MARKER`])
/// every app's [`config_stamps`] poll watches. No write into the config dir,
/// and no `tmuxy.conf` needed.
pub fn request_reload(layout: &Layout) -> std::io::Result<()> {
    crate::private_files::create_dir_all(&layout.state)?;
    crate::private_files::open_append(&layout.path(&paths::RELOAD_MARKER))?
        .set_modified(std::time::SystemTime::now())
}

/// What the user can edit under the config dir to restyle or reconfigure a
/// running app, reduced to two numbers that change whenever one of those
/// files does: every `*.css` (the themes and `custom.css`) in one, the tmux
/// config in the other (with the marker `tmuxy config reload` touches in the
/// state dir). A poll of these is how both hosts notice an edit, with no
/// file-watching dependency and no interest in which file it was.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ConfigStamps {
    pub css: u128,
    pub conf: u128,
    /// The layout's files: `ui.toml`, and the state file the app and
    /// `tmuxy ui hide/move/reset` write the state layer into.
    pub ui: u128,
    /// The values `tmuxy ui set` pushed.
    pub values: u128,
}

fn file_stamp(path: &Path) -> u128 {
    let Ok(meta) = std::fs::metadata(path) else {
        return 0;
    };
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos());
    modified ^ (u128::from(meta.len()) << 64)
}

pub fn config_stamps() -> ConfigStamps {
    let layout = Layout::current();
    let mut css = file_stamp(&layout.path(&paths::CUSTOM_CSS));
    if let Ok(entries) = std::fs::read_dir(layout.user_themes()) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("css") {
                css = css.wrapping_add(file_stamp(&path));
            }
        }
    }
    ConfigStamps {
        css,
        // The user's own plugin is config too: saving it reloads.
        conf: file_stamp(&layout.user_conf())
            .wrapping_add(file_stamp(&layout.user_plugin_manifest()))
            .wrapping_add(file_stamp(&layout.path(&paths::RELOAD_MARKER))),
        // Installing or removing a plugin adds or drops its `[ui]` layer.
        ui: file_stamp(&layout.path(&paths::UI_FILE))
            .wrapping_add(file_stamp(&layout.state_file()))
            .wrapping_add(file_stamp(&layout.lockfile())),
        values: file_stamp(&layout.path(&paths::UI_VALUES)),
    }
}
