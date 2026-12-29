//! `tmuxy-plugin.toml`: parsed only here, strictly.
//!
//! Unknown keys are errors (a misspelt `surfce` must not silently fall back to
//! a default), the file is capped before it is parsed, and every problem is
//! reported with the line it is on, which is what `tmuxy plugin check` prints.

use serde::{Deserialize, Serialize};
use toml::Spanned;

use super::{is_valid_name, manifest_name_problem, parse_version, API_VERSION};

mod actions;
mod argv;
mod guards;
mod layouts;
mod methods;
mod openers;
mod report;
pub mod sections;
mod tab_rules;
mod ui;
mod validate;

use argv::{command_problem, is_label};
pub use argv::{escape_hostile, has_hostile, is_hostile_char};
pub use guards::{Guard, GuardEvent};
pub use methods::{ArgType, Method, MethodArg, MAX_ARGS, MAX_ARG_NAME};
pub use openers::{Opener, BUILTIN_EXTENSIONS, MAX_EXTENSION, MAX_EXTENSIONS};
pub use report::Diagnostic;
use report::{line_col, Report};
pub use sections::{
    Dependency, Key, KeyTable, LayoutEntry, LinkHandler, LinkMatch, Setting, SettingType,
    SettingValue, Theme,
};
pub use tab_rules::TabRule;
pub use ui::{data_problem, resolve_page, Preset, UiPage, UiRun, UiTable};

/// Larger than any honest manifest; checked before parsing.
pub const MAX_MANIFEST_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Manifest {
    pub name: String,
    pub version: String,
    pub description: String,
    pub min_tmuxy: Option<String>,
    /// `None`: every platform.
    pub platforms: Option<Vec<Platform>>,
    pub requires: Vec<String>,
    pub actions: Vec<Action>,
    pub cli: Vec<CliVerb>,
    pub link_handlers: Vec<LinkHandler>,
    pub keys: Vec<Key>,
    pub settings: Vec<Setting>,
    pub depends: Vec<Dependency>,
    pub themes: Vec<Theme>,
    pub layouts: Vec<LayoutEntry>,
    pub guards: Vec<Guard>,
    pub methods: Vec<Method>,
    pub openers: Vec<Opener>,
    pub ui: Option<UiTable>,
    pub presets: Vec<Preset>,
}

/// An `[[actions]]` entry: the unit everything else (menus, `tmuxy plugin
/// action`) points at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Action {
    pub id: String,
    pub title: String,
    pub menu: Option<Menu>,
    pub surface: Surface,
    pub size: Option<Size>,
    pub checked: Option<TabRule>,
    pub disabled: Option<TabRule>,
    /// argv, `command[0]` relative to the plugin's root.
    pub command: Vec<String>,
    pub platforms: Option<Vec<Platform>>,
}

/// A `[[cli]]` entry: `tmuxy plugin <verb> …`, run in the caller's shell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliVerb {
    pub verb: String,
    pub description: String,
    pub command: Vec<String>,
    pub platforms: Option<Vec<Platform>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Linux,
    Macos,
}

impl Platform {
    pub fn as_str(self) -> &'static str {
        match self {
            Platform::Linux => "linux",
            Platform::Macos => "macos",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Menu {
    /// The app menu's Plugins submenu; acts on the active pane.
    App,
    /// A pane's menu; acts on that pane.
    Pane,
    /// The menu over selected text; the text reaches the plugin in a file.
    Selection,
}

impl Menu {
    pub fn as_str(self) -> &'static str {
        match self {
            Menu::App => "app",
            Menu::Pane => "pane",
            Menu::Selection => "selection",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Surface {
    /// A pane split beside the target.
    #[default]
    Split,
    /// A tab of its own, brought to the front.
    Tab,
    /// A float over the target's tab.
    Float,
    /// A float without a header over a dimmed tab; it closes with its process.
    Popup,
    /// A split, zoomed to fill the tab.
    Zoomed,
    /// No pane: the command runs behind the target, as a tmux job.
    None,
}

impl Surface {
    pub fn as_str(self) -> &'static str {
        match self {
            Surface::Split => "split",
            Surface::Tab => "tab",
            Surface::Float => "float",
            Surface::Popup => "popup",
            Surface::Zoomed => "zoomed",
            Surface::None => "none",
        }
    }

    /// Whether `size` means anything for it.
    pub fn is_floating(self) -> bool {
        matches!(self, Surface::Float | Surface::Popup)
    }
}

/// A float's size: cells, or a percentage of the tab it floats over.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Size {
    pub width: Option<Dim>,
    pub height: Option<Dim>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Dim {
    Cells(u32),
    Percent(u32),
}

impl Dim {
    /// The cells this is out of `total`, at least one.
    pub fn resolve(self, total: u32) -> u32 {
        match self {
            Dim::Cells(n) => n.max(1),
            Dim::Percent(p) => (total.saturating_mul(p) / 100).max(1),
        }
    }

    fn describe(self) -> String {
        match self {
            Dim::Cells(n) => n.to_string(),
            Dim::Percent(p) => format!("{p}%"),
        }
    }
}

impl Size {
    pub fn describe(&self) -> String {
        let part = |d: Option<Dim>| d.map(Dim::describe).unwrap_or_else(|| "default".into());
        format!("{}x{}", part(self.width), part(self.height))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawManifest {
    plugin: Spanned<RawPlugin>,
    #[serde(default)]
    actions: Vec<Spanned<actions::RawAction>>,
    #[serde(default)]
    cli: Vec<Spanned<RawCli>>,
    #[serde(default)]
    link_handlers: Vec<Spanned<validate::RawLink>>,
    #[serde(default)]
    keys: Vec<Spanned<validate::RawKey>>,
    #[serde(default)]
    settings: Vec<Spanned<validate::RawSetting>>,
    #[serde(default)]
    themes: Vec<Spanned<validate::RawTheme>>,
    #[serde(default)]
    layouts: Vec<Spanned<layouts::RawLayout>>,
    #[serde(default)]
    guards: Vec<Spanned<guards::RawGuard>>,
    #[serde(default)]
    methods: Vec<Spanned<methods::RawMethod>>,
    #[serde(default)]
    openers: Vec<Spanned<openers::RawOpener>>,
    /// Read again by `ui::ui`, with its lines.
    #[serde(default)]
    ui: Option<toml::Table>,
    #[serde(default)]
    presets: Vec<Spanned<ui::RawPreset>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawPlugin {
    api: Spanned<u32>,
    #[serde(default)]
    min_tmuxy: Option<Spanned<String>>,
    name: Spanned<String>,
    version: Spanned<String>,
    #[serde(default)]
    description: Option<Spanned<String>>,
    #[serde(default)]
    platforms: Option<Spanned<Vec<Platform>>>,
    #[serde(default)]
    requires: Option<Spanned<Vec<String>>>,
    #[serde(default)]
    depends: Option<Spanned<Vec<validate::RawDependency>>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawCli {
    verb: Spanned<String>,
    #[serde(default)]
    description: Option<String>,
    command: Spanned<Vec<String>>,
    #[serde(default)]
    platforms: Option<Vec<Platform>>,
}

/// Parse and validate a manifest. `Err` holds every problem found, so one
/// `tmuxy plugin check` run reports them all.
pub fn parse(text: &str) -> Result<Manifest, Vec<Diagnostic>> {
    if text.len() > MAX_MANIFEST_BYTES {
        return Err(vec![Diagnostic {
            line: None,
            column: None,
            message: format!(
                "manifest is {} bytes; the limit is {MAX_MANIFEST_BYTES}",
                text.len()
            ),
        }]);
    }
    let raw: RawManifest = match toml::from_str(text) {
        Ok(raw) => raw,
        Err(e) => {
            let (line, column) = e
                .span()
                .map(|span| {
                    let (l, c) = line_col(text, span.start);
                    (Some(l), Some(c))
                })
                .unwrap_or((None, None));
            return Err(vec![Diagnostic {
                line,
                column,
                message: e.message().trim().to_string(),
            }]);
        }
    };
    let mut report = Report {
        text,
        diagnostics: Vec::new(),
    };
    let manifest = validate(raw, &mut report);
    if report.diagnostics.is_empty() {
        Ok(manifest)
    } else {
        Err(report.diagnostics)
    }
}

fn validate(raw: RawManifest, report: &mut Report<'_>) -> Manifest {
    let plugin_span = raw.plugin.span();
    let plugin = raw.plugin.into_inner();

    if *plugin.api.get_ref() != API_VERSION {
        report.at(
            plugin.api.span(),
            format!(
                "api = {} is not supported; this tmuxy implements api = {API_VERSION}",
                plugin.api.get_ref()
            ),
        );
    }
    if let Some(min) = &plugin.min_tmuxy {
        if parse_version(min.get_ref()).is_none() {
            report.at(
                min.span(),
                format!("min_tmuxy {:?} is not a version (x.y.z)", min.get_ref()),
            );
        }
    }
    if let Some(problem) = manifest_name_problem(plugin.name.get_ref()) {
        report.at(plugin.name.span(), problem);
    }
    if plugin.version.get_ref().trim().is_empty() || has_hostile(plugin.version.get_ref(), false) {
        report.at(plugin.version.span(), "version must be non-empty text");
    }
    if let Some(description) = &plugin.description {
        if description
            .get_ref()
            .chars()
            .any(|c| c != '\n' && is_hostile_char(c, true))
        {
            report.at(
                description.span(),
                "description contains control characters",
            );
        }
    }
    let requires = plugin
        .requires
        .map(|r| {
            let span = r.span();
            let list = r.into_inner();
            for name in &list {
                let ok = !name.is_empty()
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._+-".contains(&b));
                if !ok {
                    report.at(
                        span.clone(),
                        format!("requires: {name:?} is not a command name"),
                    );
                }
            }
            list
        })
        .unwrap_or_default();
    if let Some(platforms) = &plugin.platforms {
        if platforms.get_ref().is_empty() {
            report.at(
                platforms.span(),
                "platforms is empty; leave it out for every platform",
            );
        }
    }

    let layouts = layouts::layouts(raw.layouts, report);
    let actions = actions::actions(raw.actions, &layouts, report);

    let mut cli = Vec::new();
    let mut seen_verbs = std::collections::HashSet::new();
    for raw_cli in raw.cli {
        let cli_span = raw_cli.span();
        let c = raw_cli.into_inner();
        let verb = c.verb.get_ref().clone();
        let starts_with_letter = verb.bytes().next().is_some_and(|b| b.is_ascii_lowercase());
        if !is_valid_name(&verb) || !starts_with_letter {
            report.at(
                c.verb.span(),
                format!(
                    "verb {verb:?}: a lowercase word starting with a letter (letters, digits, '-')"
                ),
            );
        } else if !seen_verbs.insert(verb.clone()) {
            report.at(c.verb.span(), format!("verb {verb:?} is declared twice"));
        }
        if let Some(problem) = command_problem(c.command.get_ref()) {
            report.at(c.command.span(), problem);
        }
        if c.description
            .as_deref()
            .is_some_and(|d| has_hostile(d, true))
        {
            report.at(cli_span.clone(), "description must be one line of text");
        }
        if c.platforms.as_ref().is_some_and(Vec::is_empty) {
            report.at(
                cli_span,
                "platforms is empty; leave it out for every platform",
            );
        }
        cli.push(CliVerb {
            verb,
            description: c.description.unwrap_or_default(),
            command: c.command.into_inner(),
            platforms: c.platforms,
        });
    }

    let action_ids: std::collections::HashSet<String> =
        actions.iter().map(|a| a.id.clone()).collect();
    let link_handlers = validate::links(raw.link_handlers, &action_ids, report);
    let keys = validate::keys(raw.keys, &action_ids, report);
    let settings = validate::settings(raw.settings, report);
    let depends = validate::depends(plugin.depends, plugin.name.get_ref(), report);
    let themes = validate::themes(raw.themes, report);
    let guards = guards::guards(raw.guards, report);
    let methods = methods::methods(raw.methods, report);
    let openers = openers::openers(raw.openers, report);
    let ui = raw
        .ui
        .and_then(|_| ui::ui(report, plugin.name.get_ref(), &action_ids));
    let presets = ui::presets(raw.presets, &themes, report);
    let empty = [
        actions.is_empty(),
        cli.is_empty(),
        themes.is_empty(),
        layouts.is_empty(),
        guards.is_empty(),
        methods.is_empty(),
        openers.is_empty(),
    ];
    if empty.iter().all(|e| *e) && ui.is_none() && presets.is_empty() {
        report.at(
            plugin_span,
            "the plugin declares nothing: add [ui], or an [[actions]], [[cli]], [[themes]], [[layouts]], [[guards]], [[methods]], [[openers]] or [[presets]] entry",
        );
    }

    Manifest {
        name: plugin.name.into_inner(),
        version: plugin.version.into_inner(),
        description: plugin
            .description
            .map(Spanned::into_inner)
            .unwrap_or_default(),
        min_tmuxy: plugin.min_tmuxy.map(Spanned::into_inner),
        platforms: plugin.platforms.map(Spanned::into_inner),
        requires,
        actions,
        cli,
        link_handlers,
        keys,
        settings,
        depends,
        themes,
        layouts,
        guards,
        methods,
        openers,
        ui,
        presets,
    }
}

impl Manifest {
    pub fn load(root: &std::path::Path) -> Result<Manifest, Vec<Diagnostic>> {
        let path = root.join(super::MANIFEST_FILE);
        let text = ui::read_capped(&path, MAX_MANIFEST_BYTES).map_err(|message| {
            vec![Diagnostic {
                line: None,
                column: None,
                message,
            }]
        })?;
        let mut manifest = parse(&text)?;
        let problems = ui::load_presets(root, &mut manifest);
        if problems.is_empty() {
            Ok(manifest)
        } else {
            Err(problems)
        }
    }

    pub fn capabilities(&self) -> Vec<&'static str> {
        [
            ("actions", !self.actions.is_empty()),
            ("cli", !self.cli.is_empty()),
            ("links", !self.link_handlers.is_empty()),
            ("keys", !self.keys.is_empty()),
            ("settings", !self.settings.is_empty()),
            ("themes", !self.themes.is_empty()),
            ("layouts", !self.layouts.is_empty()),
            ("depends", !self.depends.is_empty()),
            ("guards", !self.guards.is_empty()),
            ("methods", !self.methods.is_empty()),
            ("openers", !self.openers.is_empty()),
            ("ui", self.ui.is_some()),
            ("presets", !self.presets.is_empty()),
        ]
        .into_iter()
        .filter_map(|(name, has)| has.then_some(name))
        .collect()
    }

    pub fn runs_here(&self) -> bool {
        runs_on(&self.platforms)
    }

    pub fn actions_here(&self) -> impl Iterator<Item = &Action> {
        self.actions.iter().filter(|a| runs_on(&a.platforms))
    }

    pub fn methods_here(&self) -> impl Iterator<Item = &Method> {
        self.methods.iter().filter(|m| m.runs_here())
    }

    pub fn openers_here(&self) -> impl Iterator<Item = &Opener> {
        self.openers.iter().filter(|o| o.runs_here())
    }

    pub fn cli_here(&self) -> impl Iterator<Item = &CliVerb> {
        self.cli.iter().filter(|c| runs_on(&c.platforms))
    }
}

pub fn runs_on(platforms: &Option<Vec<Platform>>) -> bool {
    platforms
        .as_ref()
        .is_none_or(|list| list.contains(&super::current_platform()))
}
