//! The values of the dynamic items (docs/CUSTOMIZATION.md, "Dynamic
//! content"): what an `exec` run printed, what `tmuxy ui set` pushed, and
//! what `tmuxy ui explain` reads back.
//!
//! Two small files in the state dir carry them between processes: the
//! pushed values (`ui-values.json`, written by the CLI, read by the host
//! on its config poll) and the runs (`ui-explain.json`, written by the host,
//! read by the CLI).

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::resolve::ResolvedLayout;
use super::rows::ListRow;
use super::{unknown, Kind};
use crate::paths::{self, Layout};

/// The longest `text` kept; the rest is cut.
pub const MAX_TEXT_CHARS: usize = 256;
/// The longest `tooltip` kept.
pub const MAX_TOOLTIP_CHARS: usize = 1024;

/// What a dynamic item shows. Empty `text` hides it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemValue {
    #[serde(default)]
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tooltip: Option<String>,
    /// One word of `[a-z0-9-]`, for a theme.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub class: Option<String>,
    /// 0 to 100.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub percentage: Option<u8>,
    /// A `list` panel's rows, already made safe (`rows::read_rows`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<Vec<ListRow>>,
}

/// Whether `class` is one word a theme can match: `[a-z0-9-]`, not empty.
pub fn class_ok(class: &str) -> bool {
    !class.is_empty()
        && class.len() <= 32
        && class
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `text` as one line of at most `max` chars, control characters dropped.
pub fn one_line(text: &str, max: usize) -> String {
    text.lines()
        .next()
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control())
        .take(max)
        .collect::<String>()
        .trim_end()
        .to_string()
}

fn tooltip(text: &str) -> String {
    text.chars()
        .filter(|c| *c == '\n' || !c.is_control())
        .take(MAX_TOOLTIP_CHARS)
        .collect()
}

impl ItemValue {
    /// The value with every field made safe to send: one line of text, a
    /// tooltip of bounded length, a class that is a plain word, a
    /// percentage in range. What cannot be made safe is dropped.
    pub fn cleaned(self) -> Self {
        Self {
            text: one_line(&self.text, MAX_TEXT_CHARS),
            tooltip: self.tooltip.map(|t| tooltip(&t)).filter(|t| !t.is_empty()),
            class: self.class.filter(|c| class_ok(c)),
            percentage: self.percentage.filter(|p| *p <= 100),
            rows: self.rows,
        }
    }
}

/// How a JSON object starts: output that does is read as one.
const JSON_OBJECT: &str = "{";

/// What an `exec` run printed: one JSON object (`text`, `tooltip`,
/// `class`, `percentage`), or else its first line as the text. An object
/// that does not parse is a failed run.
pub fn read_output(stdout: &str) -> Result<ItemValue, String> {
    let trimmed = stdout.trim();
    if !trimmed.starts_with(JSON_OBJECT) {
        return Ok(ItemValue {
            text: stdout.to_string(),
            ..ItemValue::default()
        }
        .cleaned());
    }
    let object: serde_json::Map<String, Value> = serde_json::from_str(trimmed)
        .map_err(|e| format!("the JSON output does not parse: {e}"))?;
    let string = |key: &str| object.get(key).and_then(Value::as_str).map(str::to_string);
    let text = match object.get("text") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    };
    let percentage = object
        .get("percentage")
        .and_then(Value::as_f64)
        .filter(|p| (0.0..=100.0).contains(p))
        .map(|p| p.round() as u8);
    Ok(ItemValue {
        text,
        tooltip: string("tooltip"),
        class: string("class"),
        percentage,
        rows: None,
    }
    .cleaned())
}

/// The pushed values on disk, by item id. A file that is missing or does
/// not parse is no values.
pub fn read_pushed(layout: &Layout) -> BTreeMap<String, ItemValue> {
    read_json(&layout.path(&paths::UI_VALUES))
}

fn read_json<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// Write `value` atomically, so a reader never sees half of it.
fn write_json<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let text = serde_json::to_string_pretty(value).map_err(std::io::Error::other)?;
    crate::atomic_write::write_atomic(path, text + "\n")
}

/// Why `id` cannot take a pushed value in `layout`, or `None`: it must be a
/// `text` or `exec` item.
pub fn push_problem(layout: &ResolvedLayout, id: &str) -> Option<String> {
    match layout.items.get(id) {
        None => {
            let ids: Vec<&str> = layout.items.keys().map(String::as_str).collect();
            Some(unknown("item", id, &ids))
        }
        Some(item) if !matches!(item.kind, Kind::Text | Kind::Exec) => Some(format!(
            "`{id}` is a `{}` item; only a `text` or `exec` item takes a value",
            item.kind.as_str()
        )),
        Some(_) => None,
    }
}

/// Store `value` for `id`, or with `None` forget it. Every running host
/// reads the file on its next config poll and pushes it to its clients.
pub fn push(layout: &Layout, id: &str, value: Option<ItemValue>) -> std::io::Result<()> {
    let path = layout.path(&paths::UI_VALUES);
    let mut values = read_pushed(layout);
    match value {
        Some(value) => values.insert(id.to_string(), value.cleaned()),
        None => values.remove(id),
    };
    write_json(&path, &values)
}

/// What one dynamic item last did, as `tmuxy ui explain` reports it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRecord {
    /// What the item shows now.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<ItemValue>,
    /// `exec` or `pushed`: where the value came from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// When the last run started, in milliseconds since the epoch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_run: Option<u64>,
    /// How long the last run took.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    pub runs: u64,
    pub failures: u64,
    /// Why the last failed run failed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

/// The runs the host recorded, by item id.
pub fn read_runs(layout: &Layout) -> BTreeMap<String, RunRecord> {
    read_json(&layout.path(&paths::UI_EXPLAIN))
}

pub fn write_runs(layout: &Layout, runs: &BTreeMap<String, RunRecord>) -> std::io::Result<()> {
    write_json(&layout.path(&paths::UI_EXPLAIN), runs)
}
