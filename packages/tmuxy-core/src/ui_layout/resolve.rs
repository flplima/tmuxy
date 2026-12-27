//! The layers merged by id, in order: items field by field, then each area's
//! list (replace, then hide, then add), remembering which layer set what.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Serialize, Serializer};
use serde_json::{json, Map, Value};

use super::file::{kinds_for, AddEntry, AreaPatch, ItemDef, LayoutFile};
use super::parse::Lines;
use super::{Area, Kind, View, AREAS, CORE_PREFIX, USER_PREFIX};

/// Which layer set a value. Plugin layers (a manifest's `[ui]`) sit between
/// [`Origin::Defaults`] and [`Origin::State`], in install order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Origin {
    Defaults,
    /// A plugin's layer; holds its label, `plugin <name>` ([`Origin::plugin`]).
    Plugin(&'static str),
    State,
    User,
}

impl Origin {
    /// The layer of the plugin `name`.
    pub fn plugin(name: &str) -> Self {
        Self::Plugin(intern(format!("{PLUGIN_LABEL}{name}")))
    }

    /// The plugin whose layer this is.
    pub fn plugin_name(self) -> Option<&'static str> {
        match self {
            Self::Plugin(label) => label.strip_prefix(PLUGIN_LABEL),
            _ => None,
        }
    }

    /// How `--origin` and `config check` name the layer.
    pub fn label(self) -> &'static str {
        match self {
            Self::Defaults => "ui.defaults.toml",
            Self::Plugin(label) => label,
            Self::State => "state",
            Self::User => "ui.toml",
        }
    }
}

const PLUGIN_LABEL: &str = "plugin ";

/// One `&'static str` per distinct label, so an [`Origin`] stays `Copy`. The
/// set grows with the plugins ever loaded by this process, not with loads.
fn intern(label: String) -> &'static str {
    static LABELS: std::sync::OnceLock<std::sync::Mutex<BTreeSet<&'static str>>> =
        std::sync::OnceLock::new();
    let mut labels = LABELS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(known) = labels.get(label.as_str()) {
        return known;
    }
    let leaked: &'static str = Box::leak(label.into_boxed_str());
    labels.insert(leaked);
    leaked
}

impl Serialize for Origin {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.label())
    }
}

/// One layer, lowest first in the list [`resolve`] takes.
#[derive(Debug, Clone)]
pub struct Layer {
    pub origin: Origin,
    pub file: LayoutFile,
    /// Where the file says each thing, for the problems the merge finds.
    pub lines: Lines,
}

/// A problem only the merge can see: an id that names no item, an item in
/// an area that does not take its kind.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LayerProblem {
    pub origin: Origin,
    pub line: Option<usize>,
    pub message: String,
}

/// An id in an area, and the layer that put it there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Placed {
    pub id: String,
    pub origin: Origin,
}

/// An item with every layer's keys applied.
#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedItem {
    /// Its keys, `kind` always set.
    pub def: ItemDef,
    pub kind: Kind,
    /// The layer that defined it.
    pub defined_by: Origin,
    /// The layer that set each key, by key.
    pub origins: BTreeMap<String, Origin>,
}

/// Every area's list and every item, after the merge.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct ResolvedLayout {
    /// In [`AREAS`] order, every area present. An empty list means the
    /// surface draws its built-in default.
    pub areas: Vec<(&'static str, Vec<Placed>)>,
    pub items: BTreeMap<String, ResolvedItem>,
    pub problems: Vec<LayerProblem>,
    /// The ids `ui.toml` names: the app shows them as set there and
    /// `tmuxy ui hide/unhide/move` refuses them.
    pub pinned: BTreeSet<String>,
    /// The areas whose whole list `ui.toml` sets.
    pub pinned_areas: BTreeSet<String>,
}

/// What a client is sent (the `ui-layout` event).
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiLayoutPayload {
    /// Every area id, with the ordered ids it holds.
    pub areas: BTreeMap<String, Vec<String>>,
    /// Every item, by id.
    pub items: BTreeMap<String, ItemDef>,
    pub pinned: Vec<String>,
    pub pinned_areas: Vec<String>,
}

impl ResolvedLayout {
    pub fn area(&self, id: &str) -> Option<&[Placed]> {
        self.areas
            .iter()
            .find(|(area, _)| *area == id)
            .map(|(_, list)| list.as_slice())
    }

    /// The areas `id` is in.
    pub fn areas_of(&self, id: &str) -> Vec<&'static str> {
        self.areas
            .iter()
            .filter(|(_, list)| list.iter().any(|placed| placed.id == id))
            .map(|(area, _)| *area)
            .collect()
    }

    pub fn payload(&self) -> UiLayoutPayload {
        UiLayoutPayload {
            areas: self
                .areas
                .iter()
                .map(|(area, list)| {
                    let ids = list.iter().map(|placed| placed.id.clone()).collect();
                    (area.to_string(), ids)
                })
                .collect(),
            items: self
                .items
                .iter()
                .map(|(id, item)| (id.clone(), item.def.clone()))
                .collect(),
            pinned: self.pinned.iter().cloned().collect(),
            pinned_areas: self.pinned_areas.iter().cloned().collect(),
        }
    }

    /// `tmuxy ui show --json`: the payload, or with `origin` the layer
    /// beside every id and every key.
    pub fn to_json(&self, origin: bool) -> Value {
        if !origin {
            return serde_json::to_value(self.payload()).unwrap_or_default();
        }
        let areas: Map<String, Value> = self
            .areas
            .iter()
            .map(|(area, list)| (area.to_string(), json!(list)))
            .collect();
        let items: Map<String, Value> = self
            .items
            .iter()
            .map(|(id, item)| (id.clone(), item_with_origins(item)))
            .collect();
        json!({
            "areas": areas,
            "items": items,
            "pinned": self.pinned,
            "pinnedAreas": self.pinned_areas,
        })
    }
}

fn item_with_origins(item: &ResolvedItem) -> Value {
    let keys: Map<String, Value> = match serde_json::to_value(&item.def) {
        Ok(Value::Object(fields)) => fields
            .into_iter()
            .map(|(key, value)| {
                let origin = item.origins.get(&key).copied().unwrap_or(item.defined_by);
                (key, json!({ "value": value, "origin": origin }))
            })
            .collect(),
        _ => Map::new(),
    };
    json!({ "definedBy": item.defined_by, "keys": keys })
}

/// Merge `layers`, lowest first.
pub fn resolve(layers: &[Layer]) -> ResolvedLayout {
    let mut merge = Merge {
        layers,
        problems: Vec::new(),
    };
    let items = merge.items();
    let areas = AREAS
        .iter()
        .map(|area| (area.id, merge.area(area, &items)))
        .collect();
    let mut pinned = BTreeSet::new();
    let mut pinned_areas = BTreeSet::new();
    for layer in layers.iter().filter(|layer| layer.origin == Origin::User) {
        pinned.extend(layer.file.items.keys().cloned());
        for (area, patch) in &layer.file.areas {
            pinned.extend(named_ids(patch).map(str::to_string));
            if patch.items.is_some() {
                pinned_areas.insert(area.clone());
            }
        }
    }
    ResolvedLayout {
        areas,
        items,
        problems: merge.problems,
        pinned,
        pinned_areas,
    }
}

/// Every id an area patch names: its list, what it hides, what it adds.
pub fn named_ids(patch: &AreaPatch) -> impl Iterator<Item = &str> {
    patch
        .items
        .iter()
        .flatten()
        .map(String::as_str)
        .chain(patch.hide.iter().map(String::as_str))
        .chain(patch.add.iter().map(AddEntry::id))
}

/// An item while its layers are applied.
struct Building {
    fields: Map<String, Value>,
    origins: BTreeMap<String, Origin>,
    defined_by: Origin,
    kind: Kind,
}

struct Merge<'a> {
    layers: &'a [Layer],
    problems: Vec<LayerProblem>,
}

impl Merge<'_> {
    fn lines(&self, origin: Origin) -> Option<&Lines> {
        self.layers
            .iter()
            .find(|layer| layer.origin == origin)
            .map(|layer| &layer.lines)
    }

    fn report(&mut self, origin: Origin, line: Option<usize>, message: String) {
        self.problems.push(LayerProblem {
            origin,
            line,
            message,
        });
    }

    fn report_item(&mut self, origin: Origin, id: &str, message: String) {
        let line = self.lines(origin).and_then(|lines| lines.item(id));
        self.report(origin, line, message);
    }

    fn items(&mut self) -> BTreeMap<String, ResolvedItem> {
        let mut building: BTreeMap<String, Building> = BTreeMap::new();
        for layer in self.layers {
            for (id, patch) in &layer.file.items {
                let Ok(Value::Object(mut fields)) = serde_json::to_value(patch) else {
                    continue;
                };
                // A data file lives in a plugin's state dir, so only the
                // plugin that owns the panel names one.
                if layer.origin.plugin_name().is_none() && fields.remove("data").is_some() {
                    let why = format!("`{id}`: `data` is a plugin panel's key; a page of your own reads `<page>.data.json` beside it");
                    self.report_item(layer.origin, id, why);
                }
                match building.get_mut(id) {
                    Some(item) => self.change(item, layer.origin, id, fields),
                    None => {
                        if let Some(item) = self.define(layer.origin, id, patch.kind, fields) {
                            building.insert(id.clone(), item);
                        }
                    }
                }
            }
        }
        building
            .into_iter()
            .filter_map(|(id, item)| self.finish(&id, item).map(|item| (id, item)))
            .collect()
    }

    fn define(
        &mut self,
        origin: Origin,
        id: &str,
        kind: Option<Kind>,
        fields: Map<String, Value>,
    ) -> Option<Building> {
        let why = match (origin, kind) {
            (_, None) => Some(format!(
                "`{id}` names no item to change; a new item needs a `kind`"
            )),
            (_, Some(Kind::Builtin)) if !id.starts_with(CORE_PREFIX) => {
                Some(format!("`{id}`: only a `core.` item can be `builtin`"))
            }
            (Origin::User, _) if !id.starts_with(USER_PREFIX) => Some(format!(
                "`{id}` names no item to change; an item ui.toml defines takes the `user.` prefix"
            )),
            (Origin::Defaults, _) if !id.starts_with(CORE_PREFIX) => {
                Some(format!("`{id}`: the defaults define `core.` items only"))
            }
            (Origin::Plugin(_), _) => origin
                .plugin_name()
                .filter(|name| !id.starts_with(&format!("{name}.")))
                .map(|name| format!("`{id}`: plugin `{name}` defines `{name}.` items only")),
            (Origin::State, _) => Some(format!("`{id}` names no item to change")),
            _ => None,
        };
        if let Some(why) = why {
            self.report_item(origin, id, why);
            return None;
        }
        let origins = fields.keys().map(|key| (key.clone(), origin)).collect();
        Some(Building {
            kind: kind?,
            fields,
            origins,
            defined_by: origin,
        })
    }

    fn change(
        &mut self,
        item: &mut Building,
        origin: Origin,
        id: &str,
        mut fields: Map<String, Value>,
    ) {
        let asked = fields
            .get("kind")
            .and_then(Value::as_str)
            .and_then(Kind::from_name);
        if let Some(kind) = asked.filter(|kind| *kind != item.kind) {
            let refused = if item.kind == Kind::Builtin {
                Some(format!("`{id}` is `builtin`: its kind cannot be changed"))
            } else if kind == Kind::Builtin {
                Some(format!("`{id}`: only tmuxy's own items can be `builtin`"))
            } else {
                None
            };
            match refused {
                Some(why) => {
                    self.report_item(origin, id, why);
                    fields.remove("kind");
                }
                None => item.kind = kind,
            }
        }
        for (key, value) in fields {
            item.origins.insert(key.clone(), origin);
            item.fields.insert(key, value);
        }
    }

    /// Drop the keys that mean nothing for the item's kind, and read it.
    fn finish(&mut self, id: &str, mut item: Building) -> Option<ResolvedItem> {
        let kind = item.kind;
        let stray: Vec<String> = item
            .fields
            .keys()
            .filter(|key| !kinds_for(key).is_some_and(|kinds| kinds.contains(&kind)))
            .cloned()
            .collect();
        for key in stray {
            item.fields.remove(&key);
            let origin = item.origins.remove(&key).unwrap_or(item.defined_by);
            let message = format!("`{id}`: `{key}` means nothing for kind `{}`", kind.as_str());
            self.report_item(origin, id, message);
        }
        item.fields
            .insert("kind".to_string(), Value::String(kind.as_str().to_string()));
        let def: ItemDef = serde_json::from_value(Value::Object(item.fields)).ok()?;
        Some(ResolvedItem {
            def,
            kind,
            defined_by: item.defined_by,
            origins: item.origins,
        })
    }

    fn area(&mut self, area: &Area, items: &BTreeMap<String, ResolvedItem>) -> Vec<Placed> {
        let mut list: Vec<Placed> = Vec::new();
        for layer in self.layers {
            let Some(patch) = layer.file.areas.get(area.id) else {
                continue;
            };
            let origin = layer.origin;
            if let Some(ids) = &patch.items {
                list.clear();
                for id in ids {
                    if !list.iter().any(|placed| &placed.id == id) {
                        list.push(Placed {
                            id: id.clone(),
                            origin,
                        });
                    }
                }
            }
            list.retain(|placed| !patch.hide.contains(&placed.id));
            for entry in &patch.add {
                self.add(area.id, &mut list, entry, origin);
            }
        }
        list.retain(|placed| self.keeps(area, placed, items));
        list
    }

    fn add(&mut self, area: &str, list: &mut Vec<Placed>, entry: &AddEntry, origin: Origin) {
        let id = entry.id();
        list.retain(|placed| placed.id != id);
        let anchor = match entry {
            AddEntry::At(at) if at.first == Some(true) => Some((None, 0)),
            AddEntry::At(at) => at
                .before
                .as_ref()
                .map(|x| (Some(x), 0))
                .or_else(|| at.after.as_ref().map(|x| (Some(x), 1))),
            AddEntry::Id(_) => None,
        };
        let at = match anchor {
            None => list.len(),
            Some((None, _)) => 0,
            Some((Some(x), past)) => match list.iter().position(|placed| &placed.id == x) {
                Some(index) => index + past,
                None => {
                    let line = self
                        .lines(origin)
                        .and_then(|lines| lines.field(area, "add"));
                    let message = format!(
                        "`{id}` goes next to `{x}`, which `{area}` does not hold; it goes last"
                    );
                    self.report(origin, line, message);
                    list.len()
                }
            },
        };
        list.insert(
            at,
            Placed {
                id: id.to_string(),
                origin,
            },
        );
    }

    /// Why `id` in `area` names no item: when its prefix is a plugin with
    /// no layer here, that the plugin is not installed.
    fn missing(&self, id: &str, area: &str) -> String {
        let prefix = id.split_once('.').map_or(id, |(prefix, _)| prefix);
        let core_or_user = [CORE_PREFIX, USER_PREFIX]
            .iter()
            .any(|known| known.trim_end_matches('.') == prefix);
        let has_layer = self
            .layers
            .iter()
            .any(|layer| layer.origin.plugin_name() == Some(prefix));
        if core_or_user || has_layer {
            format!("`{id}` in `{area}` names no item")
        } else {
            format!("`{id}` in `{area}` names no item: plugin `{prefix}` is not installed here")
        }
    }

    /// Whether `placed` stays in `area`: it names an item, not hidden, of a
    /// kind the area takes.
    fn keeps(
        &mut self,
        area: &Area,
        placed: &Placed,
        items: &BTreeMap<String, ResolvedItem>,
    ) -> bool {
        let why = match items.get(&placed.id) {
            None => Some(self.missing(&placed.id, area.id)),
            Some(item) if item.def.hidden == Some(true) => return false,
            Some(item) if !area.takes.contains(&item.kind) => Some(format!(
                "`{}` is a `{}` item, which `{}` does not take",
                placed.id,
                item.kind.as_str(),
                area.id
            )),
            Some(item) => sheet_view_problem(area, &placed.id, item),
        };
        let Some(why) = why else {
            return true;
        };
        let line = self.lines(placed.origin).and_then(|lines| {
            lines
                .field(area.id, "add")
                .or_else(|| lines.field(area.id, "items"))
        });
        self.report(placed.origin, line, why);
        false
    }
}

/// Why `area` cannot show `item` though it takes its kind: the phone's bottom
/// sheet draws `list` panels and the tree, and a `pane` or `page` panel needs
/// a pane of its own, which the sheet has not.
fn sheet_view_problem(area: &Area, id: &str, item: &ResolvedItem) -> Option<String> {
    if area.id != "phone.bottom" || item.kind != Kind::Panel {
        return None;
    }
    let name = match item.def.panel_view() {
        View::Pane => "pane",
        View::Page => "page",
        View::List | View::Builtin => return None,
    };
    Some(format!(
        "`{id}` is a `{name}` panel, which `phone.bottom` does not take: the phone's sheet has no pane to run it in, only `list` panels and the tree"
    ))
}
