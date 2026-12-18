//! The layout of tmuxy's chrome: which items each area holds, in order, and
//! what each item is (docs/CUSTOMIZATION.md).
//!
//! One shape ([`LayoutFile`]) for every layer, merged by id in order:
//!
//! | Layer | Where | Written by |
//! | --- | --- | --- |
//! | defaults | `ui.defaults.toml`, compiled in and mirrored to the data dir | tmuxy |
//! | plugins | each manifest's `[ui]` table, in install order | the plugin |
//! | state | key `ui` of `tmuxy.state.json` | the app and `tmuxy ui hide/unhide/move/reset` |
//! | user | `ui.toml` in the config dir | the user, never tmuxy |
//!
//! [`parse`] reads a TOML layer strictly, every problem with its line and the
//! nearest valid name; [`resolve`] merges the layers into a
//! [`ResolvedLayout`] that remembers which layer set each value; [`load`]
//! reads them all from disk; the `edit` functions change the state layer.
//! What a client receives is [`UiLayoutPayload`] (the `ui-layout` event).

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

mod actions;
mod file;
mod parse;
mod resolve;
mod rows;
mod store;
mod values;

pub use actions::{
    core_actions, item_action, plugin_action, run_request, unknown_actions, ActionInfo,
    ACTIONS_JSON, RUN_REQUEST_PREFIX,
};
pub use file::{AddAt, AddEntry, AreaPatch, ItemDef, LayoutFile, ITEM_KEYS};
pub use parse::{parse, parse_section, Lines, ParsedFile, Problem, MAX_LAYOUT_BYTES};
pub use resolve::{
    named_ids, resolve, Layer, LayerProblem, Origin, Placed, ResolvedItem, ResolvedLayout,
    UiLayoutPayload,
};
pub use rows::{read_rows, ListRow, MAX_DEPTH, MAX_ROWS};
pub use store::{
    check, edit, load, load_with_state, replace_state, schema, Edit, EditError, Loaded, Position,
    DEFAULTS_TOML, STATE_KEY,
};
pub use values::{
    class_ok, one_line, push, push_problem, read_output, read_pushed, read_runs, write_runs,
    ItemValue, RunRecord,
};

/// What an item is, and so how tmuxy draws it and which areas take it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// A component tmuxy ships; only a `core.*` item can be one.
    Builtin,
    Action,
    /// A tmux format string, expanded by tmux.
    Text,
    /// An argv the server runs, never a shell line.
    Exec,
    Submenu,
    Separator,
    Panel,
}

impl Kind {
    pub const ALL: [Self; 7] = [
        Self::Builtin,
        Self::Action,
        Self::Text,
        Self::Exec,
        Self::Submenu,
        Self::Separator,
        Self::Panel,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Builtin => "builtin",
            Self::Action => "action",
            Self::Text => "text",
            Self::Exec => "exec",
            Self::Submenu => "submenu",
            Self::Separator => "separator",
            Self::Panel => "panel",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.as_str() == name)
    }
}

/// How a `panel` item shows what it has.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum View {
    Builtin,
    Pane,
    List,
    Page,
}

impl View {
    pub const NAMES: [&'static str; 4] = ["builtin", "pane", "list", "page"];
}

/// A named place that holds an ordered list of item ids, and the kinds of
/// item it takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub id: &'static str,
    pub takes: &'static [Kind],
}

const MENU: &[Kind] = &[Kind::Action, Kind::Submenu, Kind::Separator, Kind::Builtin];
const BAR: &[Kind] = &[Kind::Builtin, Kind::Action, Kind::Text, Kind::Exec];
const INSIDE: &[Kind] = &[Kind::Builtin, Kind::Text];

const fn area(id: &'static str, takes: &'static [Kind]) -> Area {
    Area { id, takes }
}

/// Every area, as docs/CUSTOMIZATION.md § "Areas" lists them. An area id
/// joins the plugin API when it ships: this list only grows.
pub const AREAS: &[Area] = &[
    area("menu.app", MENU),
    area("menu.pane", MENU),
    area("menu.tab", MENU),
    area("menu.selection", MENU),
    area("status.left", BAR),
    area("status.center", BAR),
    area("status.right", BAR),
    area("topbar.left", BAR),
    area("topbar.actions", BAR),
    area("topbar.right", BAR),
    area("tab.left", INSIDE),
    area("tab.right", INSIDE),
    area(
        "pane-header.left",
        &[Kind::Builtin, Kind::Action, Kind::Text],
    ),
    area(
        "pane-header.right",
        &[Kind::Builtin, Kind::Action, Kind::Text],
    ),
    area("overview.card", INSIDE),
    area("sidebar.left", &[Kind::Panel]),
    area("sidebar.right", &[Kind::Panel]),
    area("phone.bottom", &[Kind::Panel, Kind::Builtin]),
    area("phone.keys", &[Kind::Action]),
];

pub fn find_area(id: &str) -> Option<&'static Area> {
    AREAS.iter().find(|area| area.id == id)
}

/// What the client puts between the `text` items it has tmux expand in one
/// query (between two formats, after an id, after a record, between the
/// scopes), so no `text` may hold one.
pub const TEXT_SEPARATORS: [char; 4] = ['\u{241E}', '\u{241F}', '\u{241C}', '\u{241D}'];

/// The prefix of tmuxy's own items.
pub const CORE_PREFIX: &str = "core.";
/// The prefix of the items a user defines in `ui.toml`.
pub const USER_PREFIX: &str = "user.";

/// Why `id` is not an item id, or `None`: lowercase letters, digits, `.` and
/// `-`, as `<prefix>.<name>` where the prefix is `core`, `user` or a
/// plugin's name.
pub fn id_problem(id: &str) -> Option<String> {
    let charset = id
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-');
    if !charset {
        return Some(format!(
            "`{id}` is not an item id: use lowercase letters, digits, `.` and `-`"
        ));
    }
    match id.split_once('.') {
        Some((prefix, name)) if !prefix.is_empty() && !name.is_empty() => None,
        _ => Some(format!(
            "`{id}` is not an item id: it needs a prefix, as in `user.{id}`"
        )),
    }
}

/// The candidate closest to `name` by edit distance, when it is close enough
/// to be a likely typo.
pub fn nearest<'a>(name: &str, candidates: impl IntoIterator<Item = &'a str>) -> Option<&'a str> {
    let limit = (name.chars().count() / 3).max(2);
    candidates
        .into_iter()
        .map(|candidate| (distance(name, candidate), candidate))
        .filter(|(d, _)| *d <= limit)
        .min_by_key(|(d, _)| *d)
        .map(|(_, candidate)| candidate)
}

/// `unknown <what> \`name\``, with the nearest valid name when there is one.
pub fn unknown(what: &str, name: &str, valid: &[&str]) -> String {
    match nearest(name, valid.iter().copied()) {
        Some(near) => format!("unknown {what} `{name}`; did you mean `{near}`?"),
        None => format!("unknown {what} `{name}`"),
    }
}

/// Levenshtein distance over chars.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let above = row[j + 1];
            row[j + 1] = (above + 1)
                .min(row[j] + 1)
                .min(diagonal + usize::from(ca != *cb));
            diagonal = above;
        }
    }
    row[b.len()]
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_store;
#[cfg(test)]
mod tests_values;
