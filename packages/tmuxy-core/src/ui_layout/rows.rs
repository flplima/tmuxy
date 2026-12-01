//! The rows of a `list` panel (docs/CUSTOMIZATION.md, "Dynamic content"):
//! its `exec` prints one JSON array of rows, which the host reads here and
//! hands to its clients as the item's value. The output is untrusted: what
//! cannot be made safe to draw is dropped, and the rows are bounded in
//! number and depth.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::values::{class_ok, one_line, ItemValue, MAX_TEXT_CHARS};

/// The most rows a list keeps, children included.
pub const MAX_ROWS: usize = 500;
/// How deep `children` may nest; deeper rows are dropped.
pub const MAX_DEPTH: usize = 4;
/// The longest badge kept.
const MAX_BADGE_CHARS: usize = 32;
/// The longest action id kept.
const MAX_ACTION_CHARS: usize = 128;
/// The longest string argument kept.
const MAX_ARG_CHARS: usize = 1024;
/// The most arguments a row keeps.
const MAX_ARGS: usize = 16;

/// One row of a `list` panel.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListRow {
    pub label: String,
    /// An icon name from tmuxy's set: one word of `[a-z0-9-]`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub badge: Option<String>,
    /// The action id run on click or Enter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    /// Its arguments: plain strings, numbers and booleans.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<ListRow>,
}

/// Whether `id` reads as an action id: `<prefix>.<name>`, lowercase
/// letters, digits, `.` and `-`.
fn action_id_ok(id: &str) -> bool {
    id.len() <= MAX_ACTION_CHARS
        && id.split_once('.').is_some_and(|(prefix, name)| {
            !prefix.is_empty()
                && !name.is_empty()
                && id
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
        })
}

fn short(object: &Map<String, Value>, key: &str, max: usize) -> Option<String> {
    object
        .get(key)
        .and_then(Value::as_str)
        .map(|s| one_line(s, max))
        .filter(|s| !s.is_empty())
}

/// The arguments a row may carry: scalar values under short keys.
fn args(object: &Map<String, Value>) -> Option<Map<String, Value>> {
    let given = object.get("args")?.as_object()?;
    let kept: Map<String, Value> = given
        .iter()
        .filter(|(key, _)| !key.is_empty() && key.len() <= 64)
        .filter_map(|(key, value)| {
            let value = match value {
                Value::String(s) => Value::String(s.chars().take(MAX_ARG_CHARS).collect()),
                Value::Number(_) | Value::Bool(_) => value.clone(),
                _ => return None,
            };
            Some((key.clone(), value))
        })
        .take(MAX_ARGS)
        .collect();
    (!kept.is_empty()).then_some(kept)
}

/// Read `values` as rows at `depth`, counting each kept row in `budget`.
fn rows(values: &[Value], depth: usize, budget: &mut usize) -> Vec<ListRow> {
    let mut out = Vec::new();
    for value in values {
        if *budget == 0 {
            break;
        }
        let Some(object) = value.as_object() else {
            continue;
        };
        let Some(label) = short(object, "label", MAX_TEXT_CHARS) else {
            continue;
        };
        *budget -= 1;
        let children = match object.get("children").and_then(Value::as_array) {
            Some(children) if depth + 1 < MAX_DEPTH => rows(children, depth + 1, budget),
            _ => Vec::new(),
        };
        out.push(ListRow {
            label,
            icon: short(object, "icon", 32).filter(|icon| class_ok(icon)),
            description: short(object, "description", MAX_TEXT_CHARS),
            badge: short(object, "badge", MAX_BADGE_CHARS),
            action: short(object, "action", MAX_ACTION_CHARS).filter(|id| action_id_ok(id)),
            args: args(object),
            children,
        });
    }
    out
}

/// What a `list` panel's run printed: one JSON array of rows. Anything else
/// is a failed run, which keeps the last rows.
pub fn read_rows(stdout: &str) -> Result<ItemValue, String> {
    let value: Value = serde_json::from_str(stdout.trim())
        .map_err(|e| format!("the output is not a JSON array of rows: {e}"))?;
    let Value::Array(values) = value else {
        return Err("the output is not a JSON array of rows".to_string());
    };
    let mut budget = MAX_ROWS;
    Ok(ItemValue {
        rows: Some(rows(&values, 0, &mut budget)),
        ..ItemValue::default()
    })
}
