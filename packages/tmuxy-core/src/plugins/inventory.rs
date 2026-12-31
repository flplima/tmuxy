//! What the UI knows about plugins: the global tmux options
//! `@tmuxy-plugins` (base64 JSON) and `@tmuxy-plugins-rev`.
//!
//! They live on the tmux server rather than in a file the web server reads
//! because the client's menus belong to whatever tmux server it shows (the
//! web UI's, a local desktop app's, or a remote one over SSH). tmux announces
//! no change to a user option, so only the small `@tmuxy-plugins-rev` rides
//! the pane-metadata subscription and the `list-panes` rows; a new rev makes
//! the client read the inventory itself with one `query`.
//!
//! Written by `tmuxy plugin install|update|remove`, by `tmuxy plugin config`
//! for a plugin with layouts, which its settings reach, by `tmuxy config reload`
//! (the user's own plugin), and by every monitor when it attaches, so a fresh
//! tmux server has it too.

use base64::Engine;
use serde::Serialize;

use super::layouts::MAX_MODULE_BYTES;
use super::manifest::{GuardEvent, LinkMatch, TabRule};
use super::registry::Registry;
use super::{settings, PluginError, Result};
use crate::constants::tmux_options::{PLUGINS, PLUGINS_REV};
use crate::paths::Layout as Dirs;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Plugin {
    pub name: String,
    pub actions: Vec<Action>,
    /// The hosts its URL handlers take: a click on one asks the server
    /// (`open_link`), which checks the whole URL.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub link_hosts: Vec<String>,
    /// Whether it has text handlers: a click on plain text asks the server
    /// (`open_text`), which runs the patterns.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub text_links: bool,
    /// The closes it has `[[guards]]` for (`pane.close`, `tab.close`): the
    /// app asks the server (`run_close_guards`) only before one of those.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub guards: Vec<&'static str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub layouts: Vec<Layout>,
}

/// A `[[layouts]]` entry.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Layout {
    /// What `@tmuxy-layout` asks for it by, without the plugin's name.
    pub id: String,
    pub title: String,
    /// Changes when the module or the plugin's settings do, so each is read again.
    pub digest: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Action {
    pub id: String,
    pub title: String,
    /// `app`, `pane` or `selection`; absent for an action no menu offers.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub menu: Option<&'static str>,
    pub surface: &'static str,
    /// What of the tab checks its menu item, or greys it out.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checked: Option<TabRule>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disabled: Option<TabRule>,
}

/// The inventory of the plugins that run on this platform, the user's first.
pub fn build(dirs: &Dirs, registry: &Registry) -> Vec<Plugin> {
    registry
        .plugins
        .iter()
        .filter(|p| p.manifest.runs_here())
        .map(|p| Plugin {
            name: p.name.clone(),
            actions: p
                .manifest
                .actions_here()
                .map(|a| Action {
                    id: a.id.clone(),
                    title: a.title.clone(),
                    menu: a.menu.map(|m| m.as_str()),
                    surface: a.surface.as_str(),
                    checked: a.checked.clone(),
                    disabled: a.disabled.clone(),
                })
                .collect(),
            link_hosts: p
                .manifest
                .link_handlers
                .iter()
                .flat_map(|h| match &h.matcher {
                    LinkMatch::Url { hosts, .. } => hosts.clone(),
                    LinkMatch::Text { .. } => Vec::new(),
                })
                .collect(),
            text_links: p
                .manifest
                .link_handlers
                .iter()
                .any(|h| matches!(h.matcher, LinkMatch::Text { .. })),
            guards: GuardEvent::ALL
                .into_iter()
                .filter(|event| p.manifest.guards.iter().any(|g| g.on == *event))
                .map(GuardEvent::as_str)
                .collect(),
            layouts: p
                .manifest
                .layouts
                .iter()
                .map(|l| Layout {
                    id: l.id.clone(),
                    title: l.title.clone(),
                    digest: digest(&p.root.join(&l.file), &settings::for_layouts(dirs, p)),
                })
                .collect(),
        })
        .collect()
}

/// The option values: the base64 of the JSON, and a revision that changes
/// exactly when the JSON does (a hash of it), so publishing the same
/// inventory again sends no client to re-read it.
pub fn encode(plugins: &[Plugin]) -> (String, String) {
    let json = serde_json::to_string(plugins).unwrap_or_else(|_| "[]".to_string());
    let b64 = base64::engine::general_purpose::STANDARD.encode(json.as_bytes());
    (b64, format!("{:016x}", fnv1a(json.as_bytes())))
}

/// A hash of a module's bytes and its settings; empty when it cannot be a layout's
/// (`layouts::load` says why in the plugin's log).
fn digest(module: &std::path::Path, settings: &tmuxy_layout::Settings) -> String {
    let small = std::fs::metadata(module).is_ok_and(|m| m.len() <= MAX_MODULE_BYTES);
    small
        .then(|| std::fs::read(module).ok())
        .flatten()
        .map(|mut bytes| {
            if !settings.is_empty() {
                bytes.extend(serde_json::to_vec(settings).unwrap_or_default());
            }
            format!("{:016x}", fnv1a(&bytes))
        })
        .unwrap_or_default()
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, b| {
        (hash ^ u64::from(*b)).wrapping_mul(0x0100_0000_01b3)
    })
}

/// The tmux commands that publish the inventory, as argv. A lockfile that
/// does not load is an error, not an empty inventory: publishing one would
/// take every plugin out of every client's menus.
fn argv(dirs: &Dirs) -> Result<[Vec<String>; 2]> {
    let (b64, rev) = encode(&build(dirs, &Registry::load(dirs)?));
    let set = |option: &str, value: String| {
        vec!["set-option".to_string(), "-g".into(), option.into(), value]
    };
    Ok([set(PLUGINS, b64), set(PLUGINS_REV, rev)])
}

/// [`argv`] as control-mode lines, for the monitor.
pub fn commands(dirs: &Dirs) -> Result<Vec<String>> {
    Ok(argv(dirs)?
        .iter()
        .map(|a| crate::argv::control_line(a))
        .collect())
}

/// Publish from a CLI verb, inside `tmux run-shell` (`run_shell`). No server on
/// the socket is no error: the next monitor to attach publishes it.
pub fn publish(dirs: &Dirs) -> Result<()> {
    let [option, rev] = argv(dirs)?;
    let mut line = option;
    line.push(";".into());
    line.extend(rev);
    match crate::run_shell::tmux(dirs, &line).map_err(PluginError::from) {
        Err(PluginError::NoServer(_)) => Ok(()),
        other => other.map(|_| ()),
    }
}
