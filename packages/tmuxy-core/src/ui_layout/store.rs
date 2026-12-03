//! The layers on disk, and the state layer's edits (`tmuxy ui hide`,
//! `unhide`, `move`, `reset`). tmuxy never writes `ui.toml`: an id it names
//! is pinned, and an edit of it is refused.

use std::path::{Path, PathBuf};

use super::actions::{unknown_actions, ActionInfo};
use super::file::{AddAt, AddEntry, ItemDef, LayoutFile};
use super::parse::{parse, Lines, Problem};
use super::resolve::{resolve, Layer, LayerProblem, Origin, ResolvedLayout};
use super::{find_area, nearest, unknown, AREAS};
use crate::paths::{self, Layout};
use crate::session::{ConfigProblem, ProblemKind};

/// The default layout (`ui.defaults.toml`). It declares every area; a
/// surface that has moved to the layout lists its items here.
pub use crate::session::DEFAULT_UI_LAYOUT as DEFAULTS_TOML;

/// The key of `tmuxy.state.json` that holds the state layer.
pub const STATE_KEY: &str = "ui";

/// The layers read and merged.
#[derive(Debug, Clone, Default)]
pub struct Loaded {
    /// Every problem of every layer is in its `problems`.
    pub layout: ResolvedLayout,
    /// `ui.toml` does not parse: the layout leaves it out, and a running app
    /// keeps the last layout it had.
    pub user_error: Option<Problem>,
    /// The state layer as the state file has it.
    pub state: LayoutFile,
}

/// Read every layer of `layout`'s dirs and merge them, with `plugins` (each
/// plugin's `[ui]`, `crate::plugins::ui::layers`) between the defaults and
/// the state.
pub fn load(layout: &Layout, plugins: &[Layer]) -> Loaded {
    load_over(layout, DEFAULTS_TOML, plugins)
}

/// [`load`], over the defaults `defaults` says.
pub(super) fn load_over(layout: &Layout, defaults: &str, plugins: &[Layer]) -> Loaded {
    let mut problems = Vec::new();
    let state = match crate::session::read_state_key(layout, STATE_KEY) {
        Ok(Some(value)) => serde_json::from_value(value).unwrap_or_else(|e| {
            problems.push(LayerProblem {
                origin: Origin::State,
                line: None,
                message: format!("the state's `{STATE_KEY}` is not a layout: {e}"),
            });
            LayoutFile::default()
        }),
        Ok(None) => LayoutFile::default(),
        Err(e) => {
            tracing::warn!(error = %e, "could not read the state file's layout");
            LayoutFile::default()
        }
    };
    let (user, user_error) = match std::fs::read_to_string(layout.path(&paths::UI_FILE)) {
        Ok(text) => match parse(&text) {
            Ok(parsed) => {
                problems.extend(parsed.problems.into_iter().map(|p| at(Origin::User, p)));
                (Some((parsed.file, parsed.lines)), None)
            }
            Err(problem) => (None, Some(problem)),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (None, None),
        Err(e) => (
            None,
            Some(Problem {
                line: None,
                message: e.to_string(),
            }),
        ),
    };
    let mut resolved = resolve(&layers(defaults, plugins, state.clone(), user));
    problems.append(&mut resolved.problems);
    resolved.problems = problems;
    Loaded {
        layout: resolved,
        user_error,
        state,
    }
}

/// [`load`], with `state` in place of the state file's layer: what the
/// layout would be after a write of it.
pub fn load_with_state(layout: &Layout, plugins: &[Layer], state: LayoutFile) -> Loaded {
    let user = std::fs::read_to_string(layout.path(&paths::UI_FILE))
        .ok()
        .and_then(|text| parse(&text).ok())
        .map(|parsed| (parsed.file, parsed.lines));
    Loaded {
        layout: resolve(&layers(DEFAULTS_TOML, plugins, state.clone(), user)),
        user_error: None,
        state,
    }
}

/// Write `state` as the whole state layer (a preset applied).
pub fn replace_state(layout: &Layout, state: &LayoutFile) -> Result<(), EditError> {
    let mut state = state.clone();
    prune(&mut state);
    write_state(layout, &state)
}

fn at(origin: Origin, problem: Problem) -> LayerProblem {
    LayerProblem {
        origin,
        line: problem.line,
        message: problem.message,
    }
}

/// The layers, lowest first: the defaults, the plugins', the state, the
/// user's.
fn layers(
    defaults: &str,
    plugins: &[Layer],
    state: LayoutFile,
    user: Option<(LayoutFile, Lines)>,
) -> Vec<Layer> {
    let defaults = parse(defaults).unwrap_or_default();
    let mut layers = vec![Layer {
        origin: Origin::Defaults,
        file: defaults.file,
        lines: defaults.lines,
    }];
    layers.extend(plugins.iter().cloned());
    layers.push(Layer {
        origin: Origin::State,
        file: state,
        lines: Lines::default(),
    });
    if let Some((file, lines)) = user {
        layers.push(Layer {
            origin: Origin::User,
            file,
            lines,
        });
    }
    layers
}

/// Where an item goes in an area.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Position {
    Last,
    First,
    Before(String),
    After(String),
}

impl Position {
    /// From `--before`, `--after` and `--first`, in that order of weight;
    /// none of them is last.
    pub fn from_flags(before: Option<String>, after: Option<String>, first: bool) -> Self {
        match (before, after) {
            (Some(x), _) => Self::Before(x),
            (_, Some(x)) => Self::After(x),
            _ if first => Self::First,
            _ => Self::Last,
        }
    }
}

/// A change to the state layer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Edit {
    /// Out of `area`, or with none, out of every area (`hidden = true`).
    Hide { id: String, area: Option<String> },
    /// Undo a hide: shown again where it was, or put back into `area`, at
    /// `position` there when it is not last.
    Unhide {
        id: String,
        area: Option<String>,
        position: Position,
    },
    /// Into `area` at `position`, out of every other area.
    Move {
        id: String,
        area: String,
        position: Position,
    },
    /// Forget the state layer, for one area or all of it.
    Reset { area: Option<String> },
}

/// Why an edit was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EditError {
    UnknownItem(String),
    UnknownArea(String),
    /// `ui.toml` sets it: the user's file wins, and tmuxy never writes it.
    Pinned(String),
    Refused(String),
    Io(String),
}

impl std::fmt::Display for EditError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UnknownItem(m)
            | Self::UnknownArea(m)
            | Self::Pinned(m)
            | Self::Refused(m)
            | Self::Io(m) => f.write_str(m),
        }
    }
}

/// Apply `change` to the state layer and hand back the layout it makes.
pub fn edit(layout: &Layout, plugins: &[Layer], change: Edit) -> Result<ResolvedLayout, EditError> {
    edit_over(layout, DEFAULTS_TOML, plugins, change)
}

/// [`edit`], over the defaults `defaults` says.
pub(super) fn edit_over(
    layout: &Layout,
    defaults: &str,
    plugins: &[Layer],
    change: Edit,
) -> Result<ResolvedLayout, EditError> {
    let loaded = load_over(layout, defaults, plugins);
    if let Some(problem) = &loaded.user_error {
        return Err(EditError::Refused(format!(
            "ui.toml does not parse ({}); fix it first",
            problem.message
        )));
    }
    let current = &loaded.layout;
    validate(current, &change, &layout.path(&paths::UI_FILE))?;
    let mut state = loaded.state.clone();
    apply(&mut state, &change, current);
    if let Edit::Unhide {
        id,
        area: Some(area),
        ..
    } = &change
    {
        let after = resolve(&layers(defaults, plugins, state.clone(), None));
        let shown = after
            .area(area)
            .is_some_and(|list| list.iter().any(|placed| &placed.id == id));
        if !shown {
            state
                .areas
                .entry(area.clone())
                .or_default()
                .add
                .push(AddEntry::Id(id.clone()));
        }
    }
    prune(&mut state);
    write_state(layout, &state)?;
    Ok(load_over(layout, defaults, plugins).layout)
}

/// Refuse an edit of an unknown item or area, or of what `ui.toml` sets.
fn validate(current: &ResolvedLayout, change: &Edit, ui_toml: &Path) -> Result<(), EditError> {
    let refuse = |what: String| {
        EditError::Pinned(format!(
            "{what} is set in {}; change it there",
            ui_toml.display()
        ))
    };
    let (id, areas) = targets(change);
    for area in &areas {
        known_area(area)?;
        if current.pinned_areas.contains(*area) {
            return Err(refuse(format!("the list of `{area}`")));
        }
    }
    let Some(id) = id else {
        return Ok(());
    };
    if !current.items.contains_key(id) {
        let ids: Vec<&str> = current.items.keys().map(String::as_str).collect();
        return Err(EditError::UnknownItem(unknown("item", id, &ids)));
    }
    if current.pinned.contains(id) {
        return Err(refuse(format!("`{id}`")));
    }
    let (area, position) = match change {
        Edit::Move { area, position, .. } => (area, position),
        Edit::Unhide {
            area: Some(area),
            position,
            ..
        } if *position != Position::Last => (area, position),
        _ => return Ok(()),
    };
    check_move(current, id, area, position)?;
    if !matches!(change, Edit::Move { .. }) {
        return Ok(());
    }
    match current
        .areas_of(id)
        .into_iter()
        .find(|other| current.pinned_areas.contains(*other))
    {
        Some(other) => Err(refuse(format!("the list of `{other}`"))),
        None => Ok(()),
    }
}

/// The item and the areas an edit names.
fn targets(change: &Edit) -> (Option<&str>, Vec<&str>) {
    match change {
        Edit::Hide { id, area } | Edit::Unhide { id, area, .. } => {
            (Some(id.as_str()), area.iter().map(String::as_str).collect())
        }
        Edit::Move { id, area, .. } => (Some(id.as_str()), vec![area.as_str()]),
        Edit::Reset { area } => (None, area.iter().map(String::as_str).collect()),
    }
}

fn known_area(area: &str) -> Result<(), EditError> {
    if find_area(area).is_some() {
        return Ok(());
    }
    let names: Vec<&str> = AREAS.iter().map(|a| a.id).collect();
    Err(EditError::UnknownArea(unknown("area", area, &names)))
}

fn check_move(
    current: &ResolvedLayout,
    id: &str,
    area: &str,
    position: &Position,
) -> Result<(), EditError> {
    let kind = current.items.get(id).map(|item| item.kind);
    let takes = find_area(area).map_or(&[][..], |a| a.takes);
    if let Some(kind) = kind.filter(|kind| !takes.contains(kind)) {
        return Err(EditError::Refused(format!(
            "`{area}` does not take a `{}` item",
            kind.as_str()
        )));
    }
    let (Position::Before(anchor) | Position::After(anchor)) = position else {
        return Ok(());
    };
    let list: Vec<&str> = current
        .area(area)
        .unwrap_or_default()
        .iter()
        .map(|placed| placed.id.as_str())
        .filter(|placed| *placed != id)
        .collect();
    if list.contains(&anchor.as_str()) {
        return Ok(());
    }
    let hint = nearest(anchor, list.iter().copied())
        .map(|near| format!("; did you mean `{near}`?"))
        .unwrap_or_default();
    Err(EditError::Refused(format!(
        "`{anchor}` is not in `{area}`{hint}"
    )))
}

fn apply(state: &mut LayoutFile, change: &Edit, current: &ResolvedLayout) {
    match change {
        Edit::Hide { id, area: None } => {
            state.items.entry(id.clone()).or_default().hidden = Some(true);
        }
        Edit::Hide {
            id,
            area: Some(area),
        } => {
            let patch = state.areas.entry(area.clone()).or_default();
            patch.add.retain(|entry| entry.id() != id);
            if !patch.hide.contains(id) {
                patch.hide.push(id.clone());
            }
        }
        Edit::Unhide { id, area, position } => {
            if let Some(item) = state.items.get_mut(id) {
                item.hidden = None;
            }
            for (name, patch) in &mut state.areas {
                if area.as_ref().is_none_or(|area| area == name) {
                    patch.hide.retain(|hidden| hidden != id);
                }
            }
            if let Some(area) = area.as_ref().filter(|_| *position != Position::Last) {
                let patch = state.areas.entry(area.clone()).or_default();
                patch.add.retain(|entry| entry.id() != id);
                patch.add.push(add_entry(id, position));
            }
        }
        Edit::Move { id, area, position } => {
            for other in current
                .areas_of(id)
                .into_iter()
                .filter(|other| other != area)
            {
                let patch = state.areas.entry(other.to_string()).or_default();
                patch.add.retain(|entry| entry.id() != id);
                if !patch.hide.contains(id) {
                    patch.hide.push(id.clone());
                }
            }
            if let Some(item) = state.items.get_mut(id) {
                item.hidden = None;
            }
            let patch = state.areas.entry(area.clone()).or_default();
            patch.hide.retain(|hidden| hidden != id);
            patch.add.retain(|entry| entry.id() != id);
            patch.add.push(add_entry(id, position));
        }
        Edit::Reset { area: None } => *state = LayoutFile::default(),
        Edit::Reset { area: Some(area) } => {
            state.areas.remove(area);
        }
    }
}

fn add_entry(id: &str, position: &Position) -> AddEntry {
    let at = |before: Option<&String>, after: Option<&String>, first: Option<bool>| {
        AddEntry::At(AddAt {
            id: id.to_string(),
            before: before.cloned(),
            after: after.cloned(),
            first,
        })
    };
    match position {
        Position::Last => AddEntry::Id(id.to_string()),
        Position::First => at(None, None, Some(true)),
        Position::Before(anchor) => at(Some(anchor), None, None),
        Position::After(anchor) => at(None, Some(anchor), None),
    }
}

/// Drop what an edit left empty, so a reset state is no key at all.
fn prune(state: &mut LayoutFile) {
    state.areas.retain(|_, patch| !patch.is_empty());
    state.items.retain(|_, item| *item != ItemDef::default());
}

fn write_state(layout: &Layout, state: &LayoutFile) -> Result<(), EditError> {
    let value = if state.is_empty() {
        None
    } else {
        Some(serde_json::to_value(state).map_err(|e| EditError::Io(e.to_string()))?)
    };
    crate::session::edit_state_key(layout, STATE_KEY, |_| Ok(value))
        .map_err(|e| EditError::Io(format!("cannot write the state file: {e}")))
}

/// What `tmuxy config check` says of `ui.toml`: `None` when there is no
/// such file, else the file and every problem in it, an `action` that is
/// none of `actions` among them.
pub fn check(
    layout: &Layout,
    plugins: &[Layer],
    actions: &[ActionInfo],
) -> Option<(PathBuf, Vec<ConfigProblem>)> {
    let file = layout.path(&paths::UI_FILE);
    if std::fs::symlink_metadata(&file).is_err() {
        return None;
    }
    let loaded = load(layout, plugins);
    let wrong_actions = unknown_actions(&loaded.layout, actions);
    let problem = |line: Option<usize>, message: String| ConfigProblem {
        file: file.clone(),
        line,
        kind: ProblemKind::Ui,
        message,
    };
    let mut problems: Vec<ConfigProblem> = loaded
        .user_error
        .into_iter()
        .map(|p| problem(p.line, p.message))
        .chain(
            loaded
                .layout
                .problems
                .into_iter()
                .filter(|p| p.origin == Origin::User)
                .map(|p| problem(p.line, p.message)),
        )
        .collect();
    let lines = std::fs::read_to_string(&file)
        .ok()
        .and_then(|text| parse(&text).ok())
        .map(|parsed| parsed.lines)
        .unwrap_or_default();
    for (id, message) in wrong_actions {
        problems.push(problem(lines.item(&id), message));
    }
    problems.sort_by_key(|p| p.line);
    Some((file, problems))
}

/// The JSON Schema of a layout file, from the types the parser reads into.
pub fn schema() -> String {
    let schema = schemars::schema_for!(LayoutFile);
    let mut text = serde_json::to_string_pretty(&schema).unwrap_or_default();
    text.push('\n');
    text
}
