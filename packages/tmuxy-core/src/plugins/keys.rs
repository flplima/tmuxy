//! `[[keys]]`: tmux key bindings that run a plugin's action on the pane the
//! key was pressed in.
//!
//! A plugin key is `bind-key -T <table> <key> run-shell -b "… tmuxy plugin
//! action <plugin>:<id> --pane #{pane_id} --trigger key …"`, and that
//! `--trigger key` is how a binding is known for a plugin's. **The user
//! always wins:** a key already bound to anything else is skipped, never
//! replaced, and `tmuxy plugin list` says so. Bindings are put back when a
//! server attaches and after every config reload (a config sourced again
//! may reset the tables), and taken away when their plugin goes. The server
//! reads and binds over its control-mode connection, so the reads come after
//! a `source-file` it queued; a CLI verb, which has none, reads as an
//! external tmux and binds inside one `run-shell` (`run_shell`).

use std::borrow::Cow;
use std::collections::BTreeMap;

use super::manifest::sections::normalize_key;
use super::manifest::KeyTable;
use super::registry::Registry;
use super::{PluginError, Result};
use crate::paths::Layout;

/// What marks a binding as a plugin's.
pub const MARKER: &str = "--trigger key";

/// The command a plugin key runs: the CLI the config chain publishes, the
/// pane the key was pressed in, output dropped (a `run-shell -b` that
/// prints opens a view mode).
///
/// The client does not press a key into tmux: it reads the bindings back
/// from `list-keys` and runs each command as tmux printed it. So the command
/// holds no `$`, quote or backslash, the characters tmux escapes when it
/// prints. tmux before 3.5 escaped a `$` there in a form that parsed back to
/// another command, and the key ran nothing. The CLI is named by the option
/// the chain sets (`session::CLI_OPTION`), which `run-shell` expands and
/// shell-quotes (`#{q:…}`) when the key is pressed.
pub fn binding_command(plugin: &str, action: &str) -> String {
    let cli = crate::session::CLI_OPTION;
    format!(
        "#{{q:{cli}}} plugin action {plugin}:{action} --pane #{{pane_id}} {MARKER} >/dev/null 2>&1"
    )
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Planned {
    pub plugin: String,
    pub action: String,
    pub table: KeyTable,
    pub key: String,
    /// `None`: bound to the action. `Some`: skipped, with what holds the key.
    pub taken_by: Option<String>,
}

/// `list-keys -T <table>`, read by a CLI verb as an external tmux. Through
/// [`crate::list_keys::listing`], as the server's read is, so a read that
/// failed is an error, never an empty table. `None` when no tmux server is
/// running: `-N` stops tmux starting one to answer, which it otherwise does
/// for `list-keys`, and a server started that way reads the user's own
/// `~/.tmux.conf`, which may run anything.
fn read_table(table: KeyTable) -> Result<Option<String>> {
    let argv = [
        "-N".to_string(),
        "list-keys".into(),
        "-T".into(),
        table.as_str().into(),
    ];
    match crate::session::tmux_output(&argv) {
        Err(e) if crate::session::is_no_server(&e.to_string()) => Ok(None),
        answer => crate::list_keys::listing(answer)
            .map(Some)
            .map_err(PluginError::from),
    }
}

pub fn list_command(table: KeyTable) -> String {
    crate::list_keys::command(table.as_str())
}

fn is_ours(command: &str) -> bool {
    command.contains(MARKER) && command.contains(" plugin action ")
}

/// `(table, key)` of every plugin binding in a `list-keys` listing.
pub fn ours_in(listing: &str) -> Vec<(String, String)> {
    crate::list_keys::rows(listing)
        .filter(|row| is_ours(&row.command))
        .map(|row| (row.table.to_string(), row.key.to_string()))
        .collect()
}

fn canonical_key(key: &str) -> Cow<'_, str> {
    match normalize_key(key) {
        Some(k) => Cow::Owned(k),
        None => Cow::Borrowed(key),
    }
}

/// The binding of `key` in `listing` that is not a plugin's, as one line.
/// Both sides are compared in canonical form so modifier order or repeated
/// modifiers never hide an existing user binding.
fn user_binding_in(listing: &str, key: &str) -> Option<String> {
    let target = canonical_key(key);
    crate::list_keys::rows(listing)
        .find(|row| canonical_key(row.key) == target && !is_ours(&row.command))
        .map(|row| {
            let repeat = if row.repeat { "-r " } else { "" };
            format!(
                "bind-key {repeat}-T {} {} {}",
                row.table, row.key, row.command
            )
        })
}

/// What a user binding on `key` is, when there is one that is not a
/// plugin's: the key a plugin may not take. For what a verb shows (the
/// install prompt, `tmuxy plugin list`), never for what it binds: with no
/// server to ask, nothing holds a key.
pub fn user_binding(table: KeyTable, key: &str) -> Option<String> {
    user_binding_in(&read_table(table).ok().flatten().unwrap_or_default(), key)
}

/// The keys every plugin asks for, and which of them can be bound: the first
/// plugin to ask (install order) gets a key, a user binding keeps it.
/// `taken` is what holds a key now, from a user binding. Public for
/// `tmuxy keymap`, which answers `taken` from the config files.
pub fn plan_with(
    registry: &Registry,
    taken: impl Fn(KeyTable, &str) -> Option<String>,
) -> Vec<Planned> {
    let mut wanted: BTreeMap<(KeyTable, String), String> = BTreeMap::new();
    let mut out = Vec::new();
    for plugin in registry.plugins.iter().filter(|p| p.manifest.runs_here()) {
        for key in &plugin.manifest.keys {
            if !plugin.manifest.actions_here().any(|a| a.id == key.action) {
                continue;
            }
            let canonical = canonical_key(&key.key).into_owned();
            let slot = (key.table, canonical.clone());
            let taken_by = match wanted.get(&slot) {
                Some(owner) => Some(format!("plugin {owner}")),
                None => {
                    let user = taken(key.table, &canonical);
                    if user.is_none() {
                        wanted.insert(slot, plugin.name.clone());
                    }
                    user
                }
            };
            out.push(Planned {
                plugin: plugin.name.clone(),
                action: key.action.clone(),
                table: key.table,
                key: canonical,
                taken_by,
            });
        }
    }
    out
}

/// [`plan_with`] against the tmux server as it is now (`tmuxy plugin list`),
/// read as [`user_binding`] reads it.
pub fn plan(registry: &Registry) -> Vec<Planned> {
    plan_with(registry, user_binding)
}

/// The plan, and the commands that carry it out — unbind every plugin
/// binding, then bind every key that can be bound — as argv, from each
/// table's whole listing (`listing(table)`, a [`list_command`]'s output).
pub fn commands(
    registry: &Registry,
    listing: impl Fn(KeyTable) -> String,
) -> (Vec<Planned>, Vec<Vec<String>>) {
    let tables = [KeyTable::Prefix, KeyTable::Root].map(|t| (t, listing(t)));
    let of = |table: KeyTable| {
        tables
            .iter()
            .find(|(t, _)| *t == table)
            .map(|(_, l)| l.as_str())
            .unwrap_or_default()
    };
    let planned = plan_with(registry, |table, key| user_binding_in(of(table), key));
    let mut out = Vec::new();
    for (table, listing) in &tables {
        for (_, key) in ours_in(listing) {
            out.push(vec![
                "unbind-key".into(),
                "-T".into(),
                table.as_str().into(),
                key,
            ]);
        }
    }
    for p in planned.iter().filter(|p| p.taken_by.is_none()) {
        out.push(vec![
            "bind-key".into(),
            "-T".into(),
            p.table.as_str().into(),
            p.key.clone(),
            "run-shell".into(),
            "-b".into(),
            binding_command(&p.plugin, &p.action),
        ]);
    }
    (planned, out)
}

/// [`commands`] from a CLI verb, run inside one `run-shell`; returns the
/// plan. A table that does not read stops it before anything is bound.
pub fn apply(dirs: &Layout) -> Result<Vec<Planned>> {
    let registry = Registry::load(dirs)?;
    let (Some(prefix), Some(root)) = (read_table(KeyTable::Prefix)?, read_table(KeyTable::Root)?)
    else {
        // No server to bind into: one binds them as it attaches.
        return Ok(plan_with(&registry, |_, _| None));
    };
    let (planned, cmds) = commands(&registry, |table| match table {
        KeyTable::Prefix => prefix.clone(),
        KeyTable::Root => root.clone(),
    });
    let argv: Vec<String> = cmds.join(&[";".to_string()][..]);
    if !argv.is_empty() {
        crate::run_shell::tmux(dirs, &argv)?;
    }
    Ok(planned)
}
