//! The shape every layer has: `[areas.<area>]` and `[items.<id>]`.

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use super::{Kind, View};

/// One layer of the layout: `ui.defaults.toml`, the state layer, `ui.toml`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LayoutFile {
    /// What each area holds, by area id (`menu.app`, `status.left`, ...).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub areas: BTreeMap<String, AreaPatch>,
    /// Items defined here, or keys changed on an item a lower layer defined.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub items: BTreeMap<String, ItemDef>,
}

impl LayoutFile {
    pub fn is_empty(&self) -> bool {
        self.areas.is_empty() && self.items.is_empty()
    }
}

/// What one layer does to one area: replace its list, then hide, then add.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AreaPatch {
    /// The whole ordered list. Replaces what lower layers put there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<String>>,
    /// Removed from the list, whoever added them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hide: Vec<String>,
    /// Put into the list: an id alone goes last.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub add: Vec<AddEntry>,
}

impl AreaPatch {
    pub fn is_empty(&self) -> bool {
        self.items.is_none() && self.hide.is_empty() && self.add.is_empty()
    }
}

/// One entry of an area's `add`: an id, or an id and where it goes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum AddEntry {
    Id(String),
    At(AddAt),
}

impl AddEntry {
    pub fn id(&self) -> &str {
        match self {
            Self::Id(id) => id,
            Self::At(at) => &at.id,
        }
    }
}

/// An id, and one of `before`, `after` or `first`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AddAt {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first: Option<bool>,
}

/// An item's keys. Every one is optional: a layer above the one that
/// defines an item changes only the keys it names.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ItemDef {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<Kind>,
    /// Label, tooltip or menu text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// An icon name from tmuxy's set, or a file in `icons/` of the config dir.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// Shown only while the condition holds. Empty means always.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,
    /// True removes the item from every area.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hidden: Option<bool>,
    /// The action run on click or Enter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    /// Arguments for the action.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<serde_json::Map<String, serde_json::Value>>,
    /// A tmux format string; `#()` is refused.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// An argv, never a shell line.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exec: Option<Vec<String>>,
    /// Seconds between runs; zero runs once. Default 5.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interval: Option<u32>,
    /// Seconds before a run is killed. Default 2.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout: Option<u32>,
    /// The entries of a submenu.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view: Option<View>,
    /// For `view = "page"`: an HTML file, opened in the preview sandbox.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// For a plugin's `page` panel: the JSON file its page takes its data
    /// from, a path inside the plugin's state dir. Not for `ui.toml`: a page
    /// of your own reads `<page>.data.json` beside it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
}

impl ItemDef {
    /// How a panel shows: its `view`, else `page` when it names a page, else
    /// `pane`.
    pub fn panel_view(&self) -> View {
        self.view.unwrap_or(if self.page.is_some() {
            View::Page
        } else {
            View::Pane
        })
    }
}

const ALL: &[Kind] = &Kind::ALL;
const RUNS: &[Kind] = &[Kind::Action, Kind::Text, Kind::Exec];
const EXEC_PANEL: &[Kind] = &[Kind::Exec, Kind::Panel];

/// Every key of an item and the kinds it means something for, as
/// docs/CUSTOMIZATION.md § "Item keys" lists them (a test holds this to
/// [`ItemDef`]).
pub const ITEM_KEYS: &[(&str, &[Kind])] = &[
    ("kind", ALL),
    ("title", ALL),
    ("icon", ALL),
    ("when", ALL),
    ("hidden", ALL),
    ("action", RUNS),
    ("args", RUNS),
    ("text", &[Kind::Text]),
    ("exec", EXEC_PANEL),
    ("interval", EXEC_PANEL),
    ("timeout", &[Kind::Exec]),
    ("items", &[Kind::Submenu]),
    ("view", &[Kind::Panel]),
    ("page", &[Kind::Panel]),
    ("data", &[Kind::Panel]),
];

/// The kinds `key` means something for; `None` for a key items do not have.
pub fn kinds_for(key: &str) -> Option<&'static [Kind]> {
    ITEM_KEYS
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, kinds)| *kinds)
}
