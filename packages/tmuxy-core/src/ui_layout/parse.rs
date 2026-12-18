//! A TOML layer, read strictly: what does not parse is refused whole, and
//! every unknown area, key, kind or bad id is skipped and reported with its
//! line and the nearest valid name, so one `tmuxy config check` shows them
//! all.

use std::collections::HashMap;
use std::ops::Range;

use serde::de::DeserializeOwned;
use serde_json::{Map, Value};
use toml::de::{DeTable, DeValue};
use toml::Spanned;

use super::file::{kinds_for, AddEntry, AreaPatch, ItemDef, LayoutFile, ITEM_KEYS};
use super::{find_area, id_problem, unknown, Kind, View, AREAS, TEXT_SEPARATORS};
use crate::tmux_command::format_runs_a_command;

/// Larger than any honest layout; checked before parsing.
pub const MAX_LAYOUT_BYTES: usize = 256 * 1024;

/// One thing wrong with a layer, and the line it is on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    /// 1-based; `None` when the file as a whole is at fault.
    pub line: Option<usize>,
    pub message: String,
}

/// Where each thing a layer names is written, for the problems found only
/// when the layers are merged.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Lines {
    items: HashMap<String, usize>,
    fields: HashMap<(String, String), usize>,
}

impl Lines {
    /// The line of `[items.<id>]`.
    pub fn item(&self, id: &str) -> Option<usize> {
        self.items.get(id).copied()
    }

    /// The line of `field` (`items`, `hide`, `add`) of `[areas.<area>]`.
    pub fn field(&self, area: &str, field: &str) -> Option<usize> {
        self.fields
            .get(&(area.to_string(), field.to_string()))
            .copied()
    }
}

/// A layer as read: what was usable of it, where each part is, and what was
/// skipped.
#[derive(Debug, Clone, Default)]
pub struct ParsedFile {
    pub file: LayoutFile,
    pub lines: Lines,
    pub problems: Vec<Problem>,
}

const TOP_KEYS: &[&str] = &["areas", "items"];
const AREA_KEYS: &[&str] = &["items", "hide", "add"];

/// Read a TOML layer. `Err` when it does not parse (or is too large): such a
/// file changes nothing.
pub fn parse(text: &str) -> Result<ParsedFile, Problem> {
    if text.len() > MAX_LAYOUT_BYTES {
        return Err(Problem {
            line: None,
            message: format!(
                "the file is {} bytes; the limit is {MAX_LAYOUT_BYTES}",
                text.len()
            ),
        });
    }
    let root = parse_root(text)?;
    Ok(walk(text, root.get_ref()))
}

/// Read the layout held in the table `key` of a larger TOML file (a plugin
/// manifest's `[ui]`), lines counted in the whole file. `Ok(None)` when the
/// file has no such table.
pub fn parse_section(text: &str, key: &str) -> Result<Option<ParsedFile>, Problem> {
    let root = parse_root(text)?;
    let found = root
        .get_ref()
        .iter()
        .find(|(name, _)| name.get_ref().as_ref() == key);
    let Some((_, value)) = found else {
        return Ok(None);
    };
    let DeValue::Table(table) = value.get_ref() else {
        return Err(Problem {
            line: Some(line_of(text, value.span().start)),
            message: format!("`{key}` must be a table"),
        });
    };
    Ok(Some(walk(text, table)))
}

fn parse_root(text: &str) -> Result<Spanned<DeTable<'_>>, Problem> {
    DeTable::parse(text).map_err(|e| Problem {
        line: e.span().map(|span| line_of(text, span.start)),
        message: e.message().trim().to_string(),
    })
}

fn walk(text: &str, table: &DeTable<'_>) -> ParsedFile {
    let mut walk = Walk {
        text,
        parsed: ParsedFile::default(),
    };
    for (key, value) in table.iter() {
        match key.get_ref().as_ref() {
            "areas" => walk.areas(value),
            "items" => walk.items(value),
            other => walk.at(key.span(), unknown("key", other, TOP_KEYS)),
        }
    }
    let mut parsed = walk.parsed;
    parsed.problems.sort_by_key(|problem| problem.line);
    parsed
}

/// 1-based line of a byte offset.
fn line_of(text: &str, offset: usize) -> usize {
    text[..offset.min(text.len())].matches('\n').count() + 1
}

struct Walk<'t> {
    text: &'t str,
    parsed: ParsedFile,
}

impl Walk<'_> {
    fn line(&self, span: Range<usize>) -> usize {
        line_of(self.text, span.start)
    }

    fn at(&mut self, span: Range<usize>, message: String) {
        let line = self.line(span);
        self.report(Some(line), message);
    }

    fn report(&mut self, line: Option<usize>, message: String) {
        self.parsed.problems.push(Problem { line, message });
    }

    fn table<'a, 'i>(
        &mut self,
        value: &'a Spanned<DeValue<'i>>,
        what: &str,
    ) -> Option<&'a DeTable<'i>> {
        match value.get_ref() {
            DeValue::Table(table) => Some(table),
            _ => {
                self.at(value.span(), format!("{what} must be a table"));
                None
            }
        }
    }

    fn decode<T: DeserializeOwned>(
        &mut self,
        json: Map<String, Value>,
        span: Range<usize>,
        what: &str,
    ) -> Option<T> {
        match serde_json::from_value(Value::Object(json)) {
            Ok(value) => Some(value),
            Err(e) => {
                self.at(span, format!("{what}: {e}"));
                None
            }
        }
    }

    fn areas(&mut self, value: &Spanned<DeValue<'_>>) {
        let Some(table) = self.table(value, "`areas`") else {
            return;
        };
        let names: Vec<&str> = AREAS.iter().map(|area| area.id).collect();
        for (name, value) in table.iter() {
            let id = name.get_ref().as_ref();
            if find_area(id).is_none() {
                self.at(name.span(), unknown("area", id, &names));
                continue;
            }
            if let Some(patch) = self.area(id, value) {
                self.parsed.file.areas.insert(id.to_string(), patch);
            }
        }
    }

    fn area(&mut self, area: &str, value: &Spanned<DeValue<'_>>) -> Option<AreaPatch> {
        let what = format!("area `{area}`");
        let table = self.table(value, &what)?;
        let mut json = Map::new();
        for (key, value) in table.iter() {
            let field = key.get_ref().as_ref();
            if !AREA_KEYS.contains(&field) {
                self.at(key.span(), unknown("area key", field, AREA_KEYS));
                continue;
            }
            let line = self.line(key.span());
            self.parsed
                .lines
                .fields
                .insert((area.to_string(), field.to_string()), line);
            json.insert(field.to_string(), to_json(value.get_ref()));
        }
        let mut patch: AreaPatch = self.decode(json, value.span(), &what)?;
        let lines = &self.parsed.lines;
        let (items, hide, add) = (
            lines.field(area, "items"),
            lines.field(area, "hide"),
            lines.field(area, "add"),
        );
        if let Some(list) = patch.items.as_mut() {
            list.retain(|id| self.id_ok(items, id));
        }
        patch.hide.retain(|id| self.id_ok(hide, id));
        patch.add.retain(|entry| self.add_ok(add, entry));
        Some(patch)
    }

    fn id_ok(&mut self, line: Option<usize>, id: &str) -> bool {
        match id_problem(id) {
            Some(problem) => {
                self.report(line, problem);
                false
            }
            None => true,
        }
    }

    fn add_ok(&mut self, line: Option<usize>, entry: &AddEntry) -> bool {
        let AddEntry::At(at) = entry else {
            return self.id_ok(line, entry.id());
        };
        let anchors = [at.before.as_deref(), at.after.as_deref()];
        let positions = anchors.iter().flatten().count() + usize::from(at.first == Some(true));
        if positions > 1 {
            self.report(
                line,
                format!(
                    "`{}`: give one of `before`, `after` or `first`, not several",
                    at.id
                ),
            );
            return false;
        }
        self.id_ok(line, &at.id) && anchors.into_iter().flatten().all(|a| self.id_ok(line, a))
    }

    fn items(&mut self, value: &Spanned<DeValue<'_>>) {
        let Some(table) = self.table(value, "`items`") else {
            return;
        };
        for (name, value) in table.iter() {
            let id = name.get_ref().as_ref();
            if let Some(problem) = id_problem(id) {
                self.at(name.span(), problem);
                continue;
            }
            let line = self.line(name.span());
            self.parsed.lines.items.insert(id.to_string(), line);
            if let Some(def) = self.item(id, value) {
                self.parsed.file.items.insert(id.to_string(), def);
            }
        }
    }

    fn item(&mut self, id: &str, value: &Spanned<DeValue<'_>>) -> Option<ItemDef> {
        let what = format!("item `{id}`");
        let table = self.table(value, &what)?;
        let keys: Vec<&str> = ITEM_KEYS.iter().map(|(key, _)| *key).collect();
        let mut json = Map::new();
        let mut usable = true;
        for (key, value) in table.iter() {
            let name = key.get_ref().as_ref();
            if kinds_for(name).is_none() {
                self.at(key.span(), unknown("item key", name, &keys));
                continue;
            }
            if let Some(problem) = value_problem(name, value.get_ref()) {
                self.at(key.span(), format!("{what}: {problem}"));
                // An item of no kind tmuxy has is no item at all.
                usable &= name != "kind";
                continue;
            }
            json.insert(name.to_string(), to_json(value.get_ref()));
        }
        let def = self.decode(json, value.span(), &what)?;
        usable.then_some(def)
    }
}

/// What is wrong with a value of an item key that its type alone does not
/// say: a kind or view tmuxy does not have, a `text` that would run a
/// command, an empty argv.
fn value_problem(key: &str, value: &DeValue<'_>) -> Option<String> {
    let kinds: Vec<&str> = Kind::ALL.iter().map(|kind| kind.as_str()).collect();
    match (key, value) {
        ("kind", DeValue::String(name)) if Kind::from_name(name).is_none() => {
            Some(unknown("kind", name, &kinds))
        }
        ("view", DeValue::String(name)) if !View::NAMES.contains(&name.as_ref()) => {
            Some(unknown("view", name, &View::NAMES))
        }
        ("text", DeValue::String(text)) => text_problem(text),
        ("exec", DeValue::Array(argv)) if argv.is_empty() => {
            Some("`exec` is an argv: it needs at least the program".to_string())
        }
        _ => None,
    }
}

/// Why a `text` is refused, if it is: it would hold a separator of the
/// client's one query, or tmux could run a command expanding it.
fn text_problem(text: &str) -> Option<String> {
    if text.contains(TEXT_SEPARATORS) {
        let shown: String = TEXT_SEPARATORS.iter().collect();
        return Some(format!(
            "`text` may not hold the characters tmuxy separates values with ({shown})"
        ));
    }
    format_runs_a_command(text).map(|why| format!("`text` may not run a command: {why}"))
}

fn to_json(value: &DeValue<'_>) -> Value {
    match value {
        DeValue::String(text) => Value::String(text.to_string()),
        DeValue::Integer(int) => {
            i64::from_str_radix(int.as_str(), int.radix()).map_or(Value::Null, Value::from)
        }
        DeValue::Float(float) => float
            .as_str()
            .parse::<f64>()
            .ok()
            .and_then(serde_json::Number::from_f64)
            .map_or(Value::Null, Value::Number),
        DeValue::Boolean(flag) => Value::Bool(*flag),
        DeValue::Datetime(when) => Value::String(when.to_string()),
        DeValue::Array(values) => values.iter().map(|v| to_json(v.get_ref())).collect(),
        DeValue::Table(table) => Value::Object(
            table
                .iter()
                .map(|(key, value)| (key.get_ref().to_string(), to_json(value.get_ref())))
                .collect(),
        ),
    }
}
