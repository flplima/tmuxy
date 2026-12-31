//! A manifest's `[ui]` table and its `[[presets]]` (docs/PLUGINS-UI.md).
//!
//! `[ui]` is the plugin's layer of the layout: the items it defines, all
//! under its own prefix, and the areas it suggests for them (`add` only: a
//! plugin never replaces or hides what others placed; a whole layout is a
//! preset's). A preset is a layout file inside the plugin; the items it
//! defines join the plugin's layer, and its areas are what `tmuxy preset
//! apply` writes into the state layer.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use toml::Spanned;

use super::argv::has_hostile;

use super::report::{Diagnostic, Report};
use super::{command_problem, is_label, Manifest, Theme};
use crate::plugins::is_valid_name;
use crate::ui_layout::{self, ItemDef, Kind, LayoutFile, Lines, View, MAX_LAYOUT_BYTES};

/// The `[ui]` table as read: the layer, and where each part of it is.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UiTable {
    pub file: LayoutFile,
    pub lines: Lines,
}

/// A `[[presets]]` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Preset {
    pub id: String,
    pub title: String,
    /// A `.toml` layout file inside the plugin.
    pub file: String,
    /// A theme to select: one of the plugin's `[[themes]]` ids, or a theme
    /// name (`nord`, `other__night`).
    pub theme: Option<String>,
    /// The file, read by [`Manifest::load`]; `None` from `parse` alone.
    pub layout: Option<LayoutFile>,
}

/// Something a plugin's layout runs: an `exec` item's, or a `list` or
/// `pane` panel's, argv.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UiRun {
    /// `ui`, or `preset <id>`.
    pub from: String,
    pub item: String,
    pub argv: Vec<String>,
}

/// A page a plugin's layout shows: a `page` panel's file, inside the plugin.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UiPage {
    /// `ui`, or `preset <id>`.
    pub from: String,
    pub item: String,
    pub page: String,
    /// The file the page takes its data from, inside the plugin's state dir.
    pub data: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawPreset {
    id: Spanned<String>,
    title: Spanned<String>,
    file: Spanned<String>,
    #[serde(default)]
    theme: Option<Spanned<String>>,
}

/// The `[ui]` table of the manifest `report` reads, checked for `name`.
pub(super) fn ui(
    report: &mut Report<'_>,
    name: &str,
    actions: &HashSet<String>,
) -> Option<UiTable> {
    let parsed = match ui_layout::parse_section(report.text, "ui") {
        Ok(parsed) => parsed?,
        Err(problem) => {
            report.line(problem.line, problem.message);
            return None;
        }
    };
    for problem in parsed.problems {
        report.line(problem.line, format!("[ui]: {}", problem.message));
    }
    let mut problems = item_problems(&parsed.file, &parsed.lines, name, actions, false);
    for (area, patch) in &parsed.file.areas {
        let mut refuse = |field: &str, why: String| {
            problems.push((parsed.lines.field(area, field), why));
        };
        if patch.items.is_some() {
            refuse(
                "items",
                format!("[ui] `{area}`: a plugin suggests places with `add`; a whole list is a preset's"),
            );
        }
        if !patch.hide.is_empty() {
            refuse(
                "hide",
                format!("[ui] `{area}`: a plugin hides nothing; a preset can"),
            );
        }
        for entry in &patch.add {
            if !own(name, entry.id()) {
                refuse(
                    "add",
                    format!(
                        "[ui] `{area}`: `{}` is not one of `{name}.`'s items",
                        entry.id()
                    ),
                );
            }
        }
    }
    for (line, message) in problems {
        report.line(line, message);
    }
    Some(UiTable {
        file: parsed.file,
        lines: parsed.lines,
    })
}

fn own(name: &str, id: &str) -> bool {
    id.strip_prefix(name)
        .is_some_and(|rest| rest.starts_with('.'))
}

/// What is wrong with the items a plugin's layout defines: another prefix,
/// a `builtin`, a panel without what it shows, a command or page outside
/// the plugin, an action of its own it does not declare. With `changes`
/// (a preset), an entry with no `kind` may change keys of anyone's item.
fn item_problems(
    file: &LayoutFile,
    lines: &Lines,
    name: &str,
    actions: &HashSet<String>,
    changes: bool,
) -> Vec<(Option<usize>, String)> {
    let mut problems = Vec::new();
    for (id, def) in &file.items {
        let mut problem = |why: String| problems.push((lines.item(id), format!("`{id}`: {why}")));
        let change = changes && def.kind.is_none();
        if !own(name, id) && !change {
            problem(format!("a plugin defines `{name}.` items only"));
            continue;
        }
        match def.kind {
            Some(Kind::Builtin) => problem("only tmuxy's own items are `builtin`".into()),
            Some(Kind::Panel) => {
                if let Some(why) = panel_problem(def) {
                    problem(why);
                }
            }
            _ if def.data.is_some() => problem(DATA_IS_A_PAGE_PANELS.into()),
            _ => {}
        }
        for (key, text) in [("title", &def.title), ("text", &def.text)] {
            if text.as_deref().is_some_and(|text| has_hostile(text, true)) {
                problem(format!("{key} contains a control or invisible character"));
            }
        }
        if let Some(why) = def.exec.as_deref().and_then(command_problem) {
            problem(format!("exec: {why}"));
        }
        let declared = def
            .action
            .as_deref()
            .and_then(|action| action.strip_prefix(name)?.strip_prefix('.'))
            .is_none_or(|own_action| actions.contains(own_action));
        if !declared {
            problem("its `action` names no [[actions]] entry of this plugin".into());
        }
    }
    problems
}

const DATA_IS_A_PAGE_PANELS: &str = "`data` is a `page` panel's key";

/// What a plugin's panel lacks: a `list` and a `pane` run an `exec` of the
/// plugin (a plugin opens no bare shell), a `page` is an HTML file inside it,
/// and only a `page` takes a `data` file.
fn panel_problem(def: &ItemDef) -> Option<String> {
    match def.panel_view() {
        View::Builtin => Some("only tmuxy's own panels are `builtin`".into()),
        View::List | View::Pane if def.exec.is_none() => {
            Some("a plugin's `list` or `pane` panel runs its `exec`".into())
        }
        View::List | View::Pane => def.data.as_ref().map(|_| DATA_IS_A_PAGE_PANELS.into()),
        View::Page => match def.page.as_deref() {
            None => Some("a `page` panel names its `page` file".into()),
            Some(file) => page_problem(file)
                .map(|why| format!("page: {why}"))
                .or_else(|| Some(format!("data: {}", data_problem(def.data.as_deref()?)?))),
        },
    }
}

/// Whether `file` is made of plain names only: not absolute, no `..` or `.`.
fn plain(file: &str) -> bool {
    !file.is_empty()
        && Path::new(file)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)))
}

/// Whether `file` ends in one of `extensions`, in any case.
fn ends_in(file: &str, extensions: &[&str]) -> bool {
    Path::new(file)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| extensions.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

/// What is wrong with a plugin page's path, before the file is looked at.
pub(super) fn page_problem(file: &str) -> Option<String> {
    if has_hostile(file, false) {
        return Some(format!("{file:?} holds a control or invisible character"));
    }
    if !plain(file) {
        return Some(format!(
            "{file:?} must be a path inside the plugin (e.g. \"pages/view.html\"): not absolute, no `..` or `.`"
        ));
    }
    (!ends_in(file, &["html", "htm"])).then(|| format!("{file:?} is not an .html file"))
}

/// What is wrong with the path of a page's data file, before the state dir
/// is looked at: it is a `.json` file inside the plugin's state dir, by
/// plain names, none of them hidden.
pub fn data_problem(file: &str) -> Option<String> {
    if has_hostile(file, false) {
        return Some(format!("{file:?} holds a control or invisible character"));
    }
    let hidden = Path::new(file)
        .components()
        .any(|c| c.as_os_str().to_string_lossy().starts_with('.'));
    if !plain(file) || hidden {
        return Some(format!(
            "{file:?} must be a path inside the plugin's state dir (e.g. \"board.json\"): not absolute, no `..` or `.`, no hidden name"
        ));
    }
    (!ends_in(file, &["json"])).then(|| format!("{file:?} is not a .json file"))
}

/// The page `file` of the plugin at `root`: a regular file whose real path
/// stays inside the plugin, symlinks resolved. Checked again at every start.
pub fn resolve_page(root: &Path, file: &str) -> Result<PathBuf, String> {
    if let Some(why) = page_problem(file) {
        return Err(why);
    }
    let root = root
        .canonicalize()
        .map_err(|e| format!("resolving {}: {e}", root.display()))?;
    let real = root
        .join(file)
        .canonicalize()
        .map_err(|e| format!("page {file:?} is missing from the plugin ({e})"))?;
    if !real.starts_with(&root) {
        return Err(format!(
            "page {file:?} resolves outside the plugin, to {}",
            real.display()
        ));
    }
    if !real.is_file() {
        return Err(format!("page {file:?} is not a file"));
    }
    Ok(real)
}

pub(super) fn presets(
    raw: Vec<Spanned<RawPreset>>,
    themes: &[Theme],
    report: &mut Report<'_>,
) -> Vec<Preset> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raw {
        let p = raw.into_inner();
        let id = p.id.get_ref().clone();
        if !is_valid_name(&id) || !seen.insert(id.clone()) {
            report.at(
                p.id.span(),
                format!("preset id {id:?} is malformed or declared twice"),
            );
        }
        if !is_label(p.title.get_ref()) {
            report.at(
                p.title.span(),
                "title must be one line of text, at most 80 characters",
            );
        }
        let file = p.file.get_ref().clone();
        let inside = Path::new(&file)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)));
        if !inside || !file.ends_with(".toml") {
            report.at(
                p.file.span(),
                format!("file {file:?}: a .toml file inside the plugin"),
            );
        }
        let theme = p.theme.map(|theme| {
            let name = theme.get_ref().clone();
            let ok = themes.iter().any(|t| t.id == name) || crate::session::is_safe_css_name(&name);
            if !ok {
                report.at(theme.span(), format!("theme {name:?} is not a theme name"));
            }
            name
        });
        out.push(Preset {
            id,
            title: p.title.into_inner(),
            file,
            theme,
            layout: None,
        });
    }
    out
}

/// Read each preset's file under `root` into `manifest`, every problem with
/// its file and line.
pub(super) fn load_presets(root: &Path, manifest: &mut Manifest) -> Vec<Diagnostic> {
    let actions: HashSet<String> = manifest.actions.iter().map(|a| a.id.clone()).collect();
    let mut diagnostics = Vec::new();
    for preset in &mut manifest.presets {
        let file = preset.file.clone();
        let mut problem = |line: Option<usize>, message: String| {
            let at = line.map(|l| format!(":{l}")).unwrap_or_default();
            diagnostics.push(Diagnostic {
                line: None,
                column: None,
                message: format!("{file}{at}: {message}"),
            });
        };
        let text = match read_inside(root, &file, MAX_LAYOUT_BYTES) {
            Ok(text) => text,
            Err(why) => {
                problem(None, why);
                continue;
            }
        };
        let parsed = match ui_layout::parse(&text) {
            Ok(parsed) => parsed,
            Err(p) => {
                problem(p.line, p.message);
                continue;
            }
        };
        for p in &parsed.problems {
            problem(p.line, p.message.clone());
        }
        let found = item_problems(&parsed.file, &parsed.lines, &manifest.name, &actions, true);
        for (line, message) in found {
            problem(line, message);
        }
        preset.layout = Some(parsed.file);
    }
    diagnostics
}

/// A file inside `root`, read whole: a regular file whose real path stays
/// inside, at most `cap` bytes.
pub(super) fn read_inside(root: &Path, rel: &str, cap: usize) -> Result<String, String> {
    let path = root.join(rel);
    let real = path
        .canonicalize()
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let inside = root.canonicalize().is_ok_and(|r| real.starts_with(r));
    if !inside {
        return Err(format!("{} is outside the plugin", path.display()));
    }
    read_capped(&path, cap)
}

/// Refuses anything but a regular file (a symlink too), and reads at most one
/// byte past `cap`, so an oversized file is refused by the caller's parser.
pub(super) fn read_capped(path: &Path, cap: usize) -> Result<String, String> {
    use std::io::Read;
    let meta = std::fs::symlink_metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("{} is not a regular file", path.display()));
    }
    let mut text = String::new();
    std::fs::File::open(path)
        .and_then(|f| f.take(cap as u64 + 1).read_to_string(&mut text))
        .map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(text)
}

impl Manifest {
    /// The `[ui]` table, then each preset's file, with where each is from
    /// (`ui`, or `preset <id>`).
    fn layouts(&self) -> impl Iterator<Item = (String, &LayoutFile)> {
        let ui = self.ui.iter().map(|ui| ("ui".to_string(), &ui.file));
        let presets = self.presets.iter().filter_map(|p| {
            let layout = p.layout.as_ref()?;
            Some((format!("preset {}", p.id), layout))
        });
        ui.chain(presets)
    }

    /// Every argv its layout runs (`exec` items, `list` and `pane` panels):
    /// the `[ui]` table's, then each preset's.
    pub fn ui_runs(&self) -> Vec<UiRun> {
        self.layouts()
            .flat_map(|(from, file)| {
                file.items.iter().filter_map(move |(id, def)| {
                    Some(UiRun {
                        from: from.clone(),
                        item: id.clone(),
                        argv: def.exec.clone()?,
                    })
                })
            })
            .collect()
    }

    /// Every page its layout shows in a panel, in the order of [`Self::ui_runs`].
    pub fn ui_pages(&self) -> Vec<UiPage> {
        self.layouts()
            .flat_map(|(from, file)| {
                file.items.iter().filter_map(move |(id, def)| {
                    let page = (def.kind == Some(Kind::Panel) && def.panel_view() == View::Page)
                        .then(|| def.page.clone())??;
                    Some(UiPage {
                        from: from.clone(),
                        item: id.clone(),
                        page,
                        data: def.data.clone(),
                    })
                })
            })
            .collect()
    }

    /// The areas its `[ui]` places items in.
    pub fn ui_areas(&self) -> Vec<String> {
        self.ui
            .iter()
            .flat_map(|ui| ui.file.areas.iter())
            .filter(|(_, patch)| !patch.add.is_empty())
            .map(|(area, _)| area.clone())
            .collect()
    }

    /// Its layer of the layout: the `[ui]` table, and the items its presets
    /// define (placed only where `[ui]` or an applied preset puts them).
    pub fn ui_layer(&self) -> LayoutFile {
        let mut layer = self
            .ui
            .as_ref()
            .map(|ui| ui.file.clone())
            .unwrap_or_default();
        for layout in self.presets.iter().filter_map(|p| p.layout.as_ref()) {
            for (id, def) in &layout.items {
                if own(&self.name, id) {
                    layer.items.entry(id.clone()).or_insert_with(|| def.clone());
                }
            }
        }
        layer
    }

    /// The theme a preset selects, as the theme menu names it.
    pub fn preset_theme(&self, preset: &Preset) -> Option<String> {
        let theme = preset.theme.as_ref()?;
        Some(match self.themes.iter().find(|t| &t.id == theme) {
            Some(t) => crate::plugins::themes::theme_name(&self.name, &t.id),
            None => theme.clone(),
        })
    }
}
