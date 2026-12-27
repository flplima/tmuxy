//! The values the UI, the CLI scripts, the browser guests, CI and their build
//! scripts share with tmuxy-core and the workspace, written into files they
//! read, never copied by hand.
//!
//! This test fails when a committed one is stale; rewrite them with
//! `UPDATE_GENERATED=1 cargo test -p tmuxy-core --test generated_constants`.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use tmuxy_core::ask::prompt;
use tmuxy_core::constants::sidebar_dock;
use tmuxy_core::constants::tmux_formats::APP_PANE_TITLE;
use tmuxy_core::constants::{SIDEBAR_WINDOW_PREFIX, STASH_SESSION};
use tmuxy_core::paths::Layout;
use tmuxy_core::session::ManagedOption;
use tmuxy_core::session_snapshot::{CUSTOMIZE_WIDGET, LEFT_SIDEBAR_WIDGET};
use tmuxy_core::{PaneStateName, WindowType};

#[path = "generated/crate_graph.rs"]
mod crate_graph;
#[path = "generated/dev_loop.rs"]
mod dev_loop;
#[path = "generated/guest_keys.rs"]
mod guest_keys;
#[path = "generated/open_url.rs"]
mod open_url;
#[path = "generated/script_effect_tags.rs"]
mod script_effect_tags;
#[path = "generated/ts_literal.rs"]
mod ts_literal;
#[path = "generated/ui_layout.rs"]
mod ui_layout;
#[path = "generated/wire_fields.rs"]
mod wire_fields;

use ts_literal::{ts_char, ts_literal};

const HEADER: &str =
    "Generated from tmuxy-core by packages/tmuxy-core/tests/generated_constants.rs; do not edit.\n\
     Rewrite with UPDATE_GENERATED=1 cargo test -p tmuxy-core --test generated_constants";

fn packages() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

/// A single-quoted literal, in TypeScript and shell alike.
fn quoted(value: &str) -> String {
    assert!(
        !value.contains('\'') && !value.contains('\\'),
        "{value:?} needs escaping"
    );
    format!("'{value}'")
}

/// `ThemeMode` → `themeMode`: what the client calls a managed option.
fn client_key(option: ManagedOption) -> String {
    let name = format!("{option:?}");
    let mut chars = name.chars();
    chars
        .next()
        .map(|c| c.to_ascii_lowercase().to_string() + chars.as_str())
        .unwrap_or_default()
}

fn typescript() -> String {
    let mut out = String::new();
    for line in HEADER.lines() {
        let _ = writeln!(out, "// {line}");
    }
    script_effect_tags::typescript(&mut out);
    dev_loop::typescript(&mut out);
    for (doc, name, value) in [
        ("The session parked pane-group members live in (`STASH_SESSION`).", "STASH_SESSION", STASH_SESSION.to_string()),
        ("A pane's title with tmux's host-name seed filtered out (`tmux_formats::APP_PANE_TITLE`).", "APP_PANE_TITLE", APP_PANE_TITLE.to_string()),
        ("True while a pane runs the preview widget (`preview::pane_previews_format`).", "PANE_PREVIEWS", tmuxy_core::preview::pane_previews_format()),
        ("The core's error for a command tmux did not answer in time (`monitor_core::REPLY_TIMED_OUT`).", "REPLY_TIMED_OUT", tmuxy_core::control_mode::REPLY_TIMED_OUT.to_string()),
    ] {
        let _ = writeln!(out, "\n/** {doc} */\nexport const {name} = {};", quoted(&value));
    }
    // Laid out as prettier lays them out: a shell a line, the long format on
    // a line of its own.
    out.push_str(
        "\n/** Shells, by the basename of the program a pane runs (`constants::SHELLS`). */\n\
         export const SHELLS = [\n",
    );
    for shell in tmuxy_core::constants::SHELLS {
        let _ = writeln!(out, "  {},", quoted(shell));
    }
    out.push_str("] as const;\n");
    let _ = writeln!(
        out,
        "\n/** `1` while the shell a pane was started as is in front of it (`empty_prompt::own_shell_in_front`). */\n\
         export const OWN_SHELL_IN_FRONT =\n  {};",
        quoted(&tmuxy_core::constants::empty_prompt::own_shell_in_front())
    );
    let _ = writeln!(
        out,
        "\n/** The `sh` test that holds while a pane's shell waits at its line editor (`empty_prompt::SHELL_HOLDS_TERMINAL`). */\n\
         export const SHELL_HOLDS_TERMINAL =\n  {};",
        quoted(tmuxy_core::constants::empty_prompt::SHELL_HOLDS_TERMINAL)
    );
    let _ = writeln!(
        out,
        "\n/** The window types tmuxy's chrome is tagged with (`WindowType`); an untagged window is a tab. */\n\
         export const CHROME_WINDOW_TYPES = [{}] as const;",
        [
            WindowType::Float,
            WindowType::SidebarLeft,
            WindowType::SidebarRight,
            WindowType::Hidden,
        ]
        .map(|t| quoted(t.as_str()))
        .join(", ")
    );
    let _ = writeln!(
        out,
        "\n/** The `@tmuxy-pane-state` words tmuxy knows, in attention order (`PaneStateName`). */\n\
         export const PANE_STATES = [{}] as const;",
        PaneStateName::ALL
            .map(|s| quoted(s.as_str()))
            .join(", ")
    );
    let _ = writeln!(
        out,
        "\n/** What `tmuxy pane ask` holds a question and its answer to, in characters (`ask::prompt`). */\n\
         export const QUESTION_LIMITS = {{\n  questionChars: {},\n  choices: {},\n  choiceChars: {},\n  callerChars: {},\n  answerChars: {},\n}} as const;",
        prompt::QUESTION_MAX_CHARS,
        prompt::CHOICES_MAX,
        prompt::CHOICE_MAX_CHARS,
        prompt::CALLER_MAX_CHARS,
        prompt::ANSWER_MAX_CHARS
    );
    let _ = writeln!(
        out,
        "\n/** Sidebar column widths and drag bounds, in cells (`sidebar_dock`). */\n\
         export const SIDEBAR_DOCK = {{\n  leftCols: {},\n  rightCols: {},\n  minCols: {},\n  maxCols: {},\n}} as const;",
        sidebar_dock::LEFT_COLS,
        sidebar_dock::RIGHT_COLS,
        sidebar_dock::MIN_COLS,
        sidebar_dock::MAX_COLS
    );
    let _ = writeln!(
        out,
        "\n/** The options a menu changes, by what the client calls them (`session::ManagedOption`). */\n\
         export const MANAGED_OPTIONS = {{"
    );
    for option in ManagedOption::ALL {
        let _ = writeln!(out, "  {}: {},", client_key(option), quoted(option.name()));
    }
    out.push_str("} as const;\n");
    let _ = writeln!(
        out,
        "\n/** What a left sidebar runs, and a restore recognises (`session_snapshot::LEFT_SIDEBAR_WIDGET`). */\n\
         export const LEFT_SIDEBAR_WIDGET = {};",
        quoted(LEFT_SIDEBAR_WIDGET)
    );
    let _ = writeln!(
        out,
        "\n/** What a Customize pane runs, and a restore recognises (`session_snapshot::CUSTOMIZE_WIDGET`). */\n\
         export const CUSTOMIZE_WIDGET = {};",
        quoted(CUSTOMIZE_WIDGET)
    );
    let _ = writeln!(
        out,
        "\n/** The name prefix a sidebar window is recognised by (`constants::SIDEBAR_WINDOW_PREFIX`). */\n\
         export const SIDEBAR_WINDOW_PREFIX = {};",
        quoted(SIDEBAR_WINDOW_PREFIX)
    );
    let _ = writeln!(
        out,
        "\n/** What a client sends to move a stack's row; the monitor rewrites it (`layout::STACK_MOVE_VERB`). */\n\
         export const STACK_MOVE_VERB = {};",
        quoted(tmuxy_core::layout::STACK_MOVE_VERB)
    );
    let _ = writeln!(
        out,
        "\n/** What a client sends to take a folded row out of a stack beside a pane (`layout::STACK_LEAVE_VERB`). */\n\
         export const STACK_LEAVE_VERB = {};",
        quoted(tmuxy_core::layout::STACK_LEAVE_VERB)
    );
    let _ = writeln!(
        out,
        "\n/** What a client sends to fold a pane of the open row into its stack (`layout::STACK_JOIN_VERB`). */\n\
         export const STACK_JOIN_VERB = {};",
        quoted(tmuxy_core::layout::STACK_JOIN_VERB)
    );
    let _ = writeln!(
        out,
        "\n/** What marks a key binding as a plugin key's (`plugins::keys::MARKER`). */\n\
         export const PLUGIN_KEY_MARKER = {};",
        quoted(tmuxy_core::plugins::keys::MARKER)
    );
    let _ = writeln!(
        out,
        "\n/** The bundled scripts, in the data dir the config chain publishes to tmux (`paths::scripts_by_env`). */\n\
         export const SCRIPTS_DIR = {};",
        quoted(&tmuxy_core::paths::scripts_by_env())
    );
    let _ = writeln!(
        out,
        "\n/** The CLI dispatcher in the data dir's `bin/` (`paths::cli_by_env`). */\n\
         export const CLI_PATH = {};",
        quoted(&tmuxy_core::paths::cli_by_env())
    );
    ui_layout::names(&mut out);
    ui_shared(&mut out);
    out
}

// --- Values the UI shares with the shipped config and the CLI's scripts ---

/// The prefix the shipped defaults set (`set -g prefix` in tmuxy.defaults.conf).
fn default_prefix() -> String {
    let path = packages().join("tmuxy-core/assets/tmuxy.defaults.conf");
    let conf = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    conf.lines()
        .find_map(|line| line.trim().strip_prefix("set -g prefix "))
        .map(|key| key.trim().to_string())
        .unwrap_or_else(|| panic!("{} sets no prefix", path.display()))
}

/// The themes the UI ships (`tmuxy-ui/public/themes`), named and moded as
/// the server's `get_themes_list` names them.
fn bundled_themes() -> Vec<tmuxy_core::theme::ThemeInfo> {
    let dir = packages().join("tmuxy-ui/public/themes");
    let mut stems: Vec<(String, PathBuf)> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| path.extension().is_some_and(|ext| ext == "css"))
        .filter_map(|path| Some((path.file_stem()?.to_str()?.to_string(), path)))
        .collect();
    stems.sort();
    stems
        .into_iter()
        .map(|(name, path)| {
            let css = std::fs::read_to_string(&path).unwrap_or_default();
            tmuxy_core::theme::ThemeInfo::from_css(name, &css)
        })
        .collect()
}

fn ui_shared(out: &mut String) {
    let appearance =
        serde_json::to_value(tmuxy_core::theme::Appearance::default()).unwrap_or_default();
    let _ = writeln!(
        out,
        "\n/** The appearance options before a config has said (`theme::Appearance::default()`, tmuxy.defaults.conf's). */\n\
         export const DEFAULT_APPEARANCE = {} as const;",
        ts_literal(&appearance, "")
    );
    let _ = writeln!(
        out,
        "\n/** The prefix key tmuxy.defaults.conf sets. */\nexport const DEFAULT_PREFIX = {};",
        quoted(&default_prefix())
    );
    let _ = writeln!(
        out,
        "\n/** What `tmuxy-widget` prints before a widget's name (`constants::WIDGET_MARKER`). */\n\
         export const WIDGET_MARKER = {};",
        quoted(tmuxy_core::constants::WIDGET_MARKER)
    );
    let _ = writeln!(
        out,
        "\n/** The buffer the client stages a paste in (`constants::PASTE_BUFFER`). */\n\
         export const PASTE_BUFFER = {};",
        quoted(tmuxy_core::constants::PASTE_BUFFER)
    );
    let _ = writeln!(
        out,
        "\n/** Which links a pane printed may be opened (`host::command::is_openable_url`). */\n\
         export const OPENABLE_URL = {{\n  schemes: [{}],\n  forbidden: [{}],\n}} as const;",
        tmuxy_core::constants::OPENABLE_URL_SCHEMES
            .map(quoted)
            .join(", "),
        tmuxy_core::constants::URL_FORBIDDEN_CHARS
            .map(ts_char)
            .join(", ")
    );
    out.push_str(
        "\n/** The themes the app ships, as the server lists them (`theme::get_themes_list`). */\n\
         export const BUNDLED_THEMES = [\n",
    );
    for theme in bundled_themes() {
        let value = serde_json::to_value(&theme).unwrap_or_default();
        let _ = writeln!(out, "  {},", ts_literal(&value, "  "));
    }
    out.push_str("];\n");
}

fn shell_ui_shared(out: &mut String) {
    let _ = writeln!(
        out,
        "\n# What tmuxy-widget prints before a widget's name, for the client to draw it.\nWIDGET_MARKER={}",
        quoted(tmuxy_core::constants::WIDGET_MARKER)
    );
    open_url::shell(out);
}

fn shell() -> String {
    let mut out = String::from("#!/bin/bash\n");
    for line in HEADER.lines() {
        let _ = writeln!(out, "# {line}");
    }
    out.push_str("# Sourced by _lib.\n# shellcheck disable=SC2034\n");
    let _ = writeln!(
        out,
        "\n# The session parked pane-group members live in: never a real session.\nSTASH_SESSION={}",
        quoted(STASH_SESSION)
    );
    let _ = writeln!(
        out,
        "\n# A pane's title with tmux's host-name seed filtered out: tmux seeds every\n# pane's title with the host name.\nAPP_PANE_TITLE_FMT={}",
        quoted(APP_PANE_TITLE)
    );
    shell_cli_contract(&mut out);
    shell_tmux_names(&mut out);
    shell_ui_shared(&mut out);
    dev_loop::shell(&mut out);
    out
}

/// The `@tmuxy-*` options, window types and defaults the scripts read and
/// write (`constants::tmux_options`, `WindowType`, `session`).
fn shell_tmux_names(out: &mut String) {
    use tmuxy_core::constants::tmux_options as o;
    let _ = writeln!(
        out,
        "\n# The `@tmuxy-pane-state` words tmuxy knows (`PaneStateName`): all that\n# `tmuxy pane state` takes.\n\
         PANE_STATE_WORDS={}",
        quoted(&PaneStateName::ALL.map(PaneStateName::as_str).join("|"))
    );
    let busy = PaneStateName::BUSY.map(PaneStateName::as_str).join("|");
    let _ = writeln!(
        out,
        "# What a close asks about.\nPANE_STATES_BUSY={}",
        quoted(&busy)
    );
    out.push_str("\n# The tmuxy options the scripts read and write (`constants::tmux_options`).\n");
    for (name, value) in [
        ("WINDOW_TYPE", o::WINDOW_TYPE),
        ("SIDEBAR_HIDDEN", o::SIDEBAR_HIDDEN),
        ("FLOAT_MINIMIZED", o::FLOAT_MINIMIZED),
        ("COLLAPSIBLE", o::COLLAPSIBLE),
        ("FOCUS_REQUEST", o::FOCUS_REQUEST),
        ("GROUP_ID", o::GROUP_ID),
        ("PANE_RESTORE", o::PANE_RESTORE),
        ("PANE_STATE", o::PANE_STATE),
        ("PANE_STATUS", o::PANE_STATUS),
        ("PANE_LABEL", o::PANE_LABEL),
        ("PANE_WIDGET", o::PANE_WIDGET),
        ("PANE_PREVIEW", o::PANE_PREVIEW),
        ("PANE_PREVIEW_NET", o::PANE_PREVIEW_NET),
        ("PANE_PREVIEW_DATA", o::PANE_PREVIEW_DATA),
        ("PANE_PREVIEW_SOURCE", o::PANE_PREVIEW_SOURCE),
        ("SEND_INBOX", o::SEND_INBOX),
        ("AGENT_INBOX", o::AGENT_INBOX),
        ("ASK", o::ASK),
        ("CONFIRM_CLOSE", o::CONFIRM_CLOSE),
    ] {
        let _ = writeln!(out, "OPT_{name}={}", quoted(value));
    }
    let _ = writeln!(
        out,
        "\n# The window types tmuxy's chrome is tagged with (`WindowType`); an\n\
         # untagged window is a tab. A sidebar's window is named by its prefix.\n\
         WINDOW_TYPE_FLOAT={}\nWINDOW_TYPE_SIDEBAR_LEFT={}\nWINDOW_TYPE_SIDEBAR_RIGHT={}\n\
         WINDOW_TYPE_HIDDEN={}\nSIDEBAR_WINDOW_PREFIX={}",
        quoted(WindowType::Float.as_str()),
        quoted(WindowType::SidebarLeft.as_str()),
        quoted(WindowType::SidebarRight.as_str()),
        quoted(WindowType::Hidden.as_str()),
        quoted(SIDEBAR_WINDOW_PREFIX)
    );
    let _ = writeln!(
        out,
        "\n# The socket a released build serves when TMUX_SOCKET is unset, and the\n\
         # session it attaches to (`session::DEFAULT_TMUX_SOCKET`, `DEFAULT_SESSION_NAME`).\n\
         DEFAULT_TMUX_SOCKET={}\nDEFAULT_SESSION={}",
        quoted(tmuxy_core::session::DEFAULT_TMUX_SOCKET),
        quoted(tmuxy_core::DEFAULT_SESSION_NAME)
    );
}

/// The CLI's contract (`cli_contract`).
fn shell_cli_contract(out: &mut String) {
    use tmuxy_core::cli_contract as c;
    let _ = writeln!(
        out,
        "\n# The CLI's exit codes and its failure under --json (`cli_contract`).\n\
         EXIT_FAILED={}\nEXIT_USAGE={}\nEXIT_TARGET={}\nEXIT_NO_SERVER={}\nEXIT_SENT={}\nJSON_FAILURE_FORMAT={}",
        c::EXIT_FAILED,
        c::EXIT_USAGE,
        c::EXIT_TARGET,
        c::EXIT_NO_SERVER,
        c::EXIT_SENT,
        quoted(c::JSON_FAILURE_FORMAT)
    );
    let _ = writeln!(
        out,
        "\n# What tmux says when there is no server on the socket (`session::NO_SERVER_SIGNS`).\n\
         NO_SERVER_SIGNS=({})",
        tmuxy_core::session::NO_SERVER_SIGNS.map(quoted).join(" ")
    );
}

/// The guest's tmuxy layout: tmuxy's own on Linux for a `root` whose home is
/// `/root`, as `paths` resolves it.
fn guest_layout() -> Layout {
    let home = PathBuf::from("/root");
    Layout {
        config: home.join(".config/tmuxy"),
        data: home.join(".local/share/tmuxy"),
        state: home.join(".local/state/tmuxy"),
        home,
    }
}

fn guest_json() -> String {
    let layout = guest_layout();
    let path = |p: PathBuf| p.display().to_string();
    // Keys in sorted order: serde_json keeps insertion order when another
    // crate of the build turns on its `preserve_order`, and sorts otherwise,
    // so only a sorted literal reads the same both ways.
    let value = serde_json::json!({
        "_generated": HEADER.lines().collect::<Vec<_>>(),
        "confAssets": [
            tmuxy_core::paths::ESSENTIALS_CONF.name,
            tmuxy_core::paths::DEFAULTS_CONF.name,
        ],
        "configDir": path(layout.config.clone()),
        "dataDir": path(layout.data.clone()),
        "entryConf": path(layout.entry_conf()),
        "entryConfText": tmuxy_core::session::guest_entry_conf(&layout),
        "stateDir": path(layout.state.clone()),
    });
    format!(
        "{}\n",
        serde_json::to_string_pretty(&value).unwrap_or_default()
    )
}

fn check(path: PathBuf, generated: String) {
    if std::env::var_os("UPDATE_GENERATED").is_some() {
        tmuxy_core::atomic_write::write_atomic(&path, generated)
            .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed == generated,
        "{} is stale: rewrite it with UPDATE_GENERATED=1 cargo test -p tmuxy-core --test generated_constants",
        path.display()
    );
}

#[test]
fn the_ui_module_is_tmuxy_cores_values() {
    check(
        packages().join("tmuxy-ui/src/domain/tmuxyConstants.gen.ts"),
        typescript(),
    );
}

#[test]
fn the_ui_url_cases_are_tmuxy_cores_verdicts() {
    check(
        packages().join("tmuxy-ui/src/infra/__tests__/openableUrlCases.gen.json"),
        open_url::openable_url_cases(),
    );
}

#[test]
fn the_cli_file_is_tmuxy_cores_values() {
    check(packages().join("tmuxy-cli/bin/tmuxy/_options"), shell());
}

#[test]
fn the_guest_layout_and_chain_are_tmuxy_cores() {
    check(
        packages().join("tmuxy-ui/scripts/lib/guest.gen.json"),
        guest_json(),
    );
}

#[test]
fn the_guest_key_bindings_are_the_shipped_confs() {
    check(
        packages().join("tmuxy-ui/src/infra/transport/drivers/guest/defaultKeybindings.gen.json"),
        guest_keys::guest_keybindings(),
    );
}

#[test]
fn the_crate_graph_is_cargos() {
    check(
        packages().join("tmuxy-core/tests/generated/crate-graph.gen.json"),
        crate_graph::crate_graph_json(),
    );
}

#[test]
fn the_ui_wire_fields_are_tmuxy_cores_structs() {
    check(
        packages().join("tmuxy-ui/src/domain/wireFields.gen.ts"),
        wire_fields::typescript(),
    );
}
