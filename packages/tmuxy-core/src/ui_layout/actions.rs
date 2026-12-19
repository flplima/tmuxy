//! The actions an item can name: tmuxy's own, from the manifest the UI's
//! registry writes (`assets/ui-actions.json`), and each installed plugin's
//! `<plugin>.<id>`. `tmuxy ui actions` lists them, `tmuxy config check`
//! checks every `action` ui.toml names against them.

use serde::{Deserialize, Serialize};

use super::resolve::{Origin, ResolvedLayout};
use super::{nearest, Kind, CORE_PREFIX};

/// The UI registry's manifest, compiled in.
pub const ACTIONS_JSON: &str = include_str!("../../assets/ui-actions.json");

/// One action: its id, title, the key bound to it and who defines it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActionInfo {
    pub id: String,
    pub title: String,
    /// `none`, `pane`, `tab` or `selection`; a plugin's is `pane`.
    #[serde(default)]
    pub scope: String,
    /// The key bound to it in the default config, as the UI prints it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    /// `core`, or the plugin's name.
    #[serde(default = "core_source")]
    pub source: String,
    /// Types, pastes or sends keys into a pane, or changes `@tmuxy-send-ask`:
    /// only the app itself may run it, never `tmuxy ui run`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub input: bool,
}

fn core_source() -> String {
    "core".to_string()
}

#[derive(Deserialize)]
struct Manifest {
    actions: Vec<ActionInfo>,
}

/// tmuxy's own actions, in the registry's order.
pub fn core_actions() -> Vec<ActionInfo> {
    serde_json::from_str::<Manifest>(ACTIONS_JSON)
        .map(|manifest| manifest.actions)
        .unwrap_or_default()
}

/// A plugin's action, as `tmuxy ui actions` lists it.
pub fn plugin_action(plugin: &str, id: &str, title: &str) -> ActionInfo {
    ActionInfo {
        id: format!("{plugin}.{id}"),
        title: title.to_string(),
        scope: "pane".to_string(),
        key: None,
        source: plugin.to_string(),
        input: false,
    }
}

/// The action an item runs: its `action`, or for an `action` item that
/// names none, the action of its own id.
pub fn item_action(id: &str, kind: Kind, action: Option<&str>) -> Option<String> {
    match (kind, action) {
        (_, Some(action)) => Some(action.to_string()),
        (Kind::Action, None) => Some(id.to_string()),
        _ => None,
    }
}

/// Each item ui.toml sets whose action is not one of `known`: its id and
/// why, with the nearest known id.
pub fn unknown_actions(layout: &ResolvedLayout, known: &[ActionInfo]) -> Vec<(String, String)> {
    let ids: Vec<&str> = known.iter().map(|action| action.id.as_str()).collect();
    let mut problems = Vec::new();
    for (id, item) in &layout.items {
        let set_by_user =
            item.defined_by == Origin::User || item.origins.get("action") == Some(&Origin::User);
        if !set_by_user {
            continue;
        }
        let Some(action) = item_action(id, item.kind, item.def.action.as_deref()) else {
            continue;
        };
        if ids.contains(&action.as_str()) {
            continue;
        }
        if item.def.action.is_none() && !id.starts_with(CORE_PREFIX) {
            problems.push((
                id.clone(),
                format!("`{id}`: an `action` item needs an `action`"),
            ));
            continue;
        }
        let whose = if action.starts_with(CORE_PREFIX) {
            "tmuxy has no action"
        } else {
            "no installed plugin has an action"
        };
        let hint = nearest(&action, ids.iter().copied())
            .map(|near| format!("; did you mean `{near}`?"))
            .unwrap_or_default();
        problems.push((id.clone(), format!("`{id}`: {whose} `{action}`{hint}")));
    }
    problems
}

/// What `tmuxy ui run` sets `@tmuxy-focus-request` to: `run:` and the
/// request as base64url JSON, so the value holds no comma (the option rides
/// a comma-separated `list-windows` row). `stamp` makes the same request
/// twice a change the subscription reports.
pub fn run_request(
    action: &str,
    pane: Option<&str>,
    args: &serde_json::Map<String, serde_json::Value>,
    stamp: u128,
) -> String {
    use base64::Engine;
    let request = serde_json::json!({
        "action": action,
        "paneId": pane,
        "args": args,
        "stamp": stamp.to_string(),
    });
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(request.to_string());
    format!("{RUN_REQUEST_PREFIX}{encoded}")
}

/// The prefix of a focus request that runs an action.
pub const RUN_REQUEST_PREFIX: &str = "run:";
