//! Presets (docs/PLUGINS-UI.md): a whole look a plugin ships, a layout file
//! and a theme, or one tmuxy ships itself (`core:<id>`). `apply` writes the
//! layout into the state layer and selects the theme; `export` writes a
//! plugin holding the look you have now.

use std::collections::BTreeMap;

use super::manifest::Preset;
use super::registry::{Installed, Registry};
use super::{PluginError, Result};
use crate::paths::Layout;
use crate::session::{self, ManagedOption};
use crate::ui_layout::{self, Layer, LayoutFile, ResolvedLayout};

pub mod builtin;
mod export;
pub use export::export;

/// A preset and who ships it: a plugin, or tmuxy ([`builtin::OWNER`]).
#[derive(Debug, Clone, Copy)]
pub struct Chosen<'a> {
    pub owner: &'a str,
    pub preset: &'a Preset,
}

impl Chosen<'_> {
    /// The theme it selects, as a theme name.
    pub fn theme(&self, registry: &Registry) -> Option<String> {
        if self.owner == builtin::OWNER {
            return self.preset.theme.clone();
        }
        let plugin = registry.plugins.iter().find(|p| p.name == self.owner)?;
        plugin.manifest.preset_theme(self.preset)
    }
}

/// Every preset on offer: tmuxy's own, then each usable plugin's.
pub fn all(registry: &Registry) -> Vec<Chosen<'_>> {
    let own = builtin::all().iter().map(|preset| Chosen {
        owner: builtin::OWNER,
        preset,
    });
    let plugins = registry
        .plugins
        .iter()
        .filter(|p| p.manifest.runs_here())
        .flat_map(|p: &Installed| {
            p.manifest.presets.iter().map(move |preset| Chosen {
                owner: &p.name,
                preset,
            })
        });
    own.chain(plugins).collect()
}

/// `<plugin>:<id>` and the preset it names; `core:<id>` is tmuxy's own.
pub fn find<'a>(registry: &'a Registry, target: &str) -> Result<Chosen<'a>> {
    let (name, id) = target.split_once(':').ok_or_else(|| {
        PluginError::Invalid(format!("{target:?}: name a preset as <plugin>:<id>"))
    })?;
    let (owner, presets): (&str, &[Preset]) = match name {
        builtin::OWNER => (builtin::OWNER, builtin::all()),
        _ => {
            let plugin = registry.require(name)?;
            (&plugin.name, &plugin.manifest.presets)
        }
    };
    let preset = presets
        .iter()
        .find(|p| p.id == id)
        .ok_or_else(|| PluginError::NotFound(format!("{name:?} has no preset {id:?}")))?;
    Ok(Chosen { owner, preset })
}

/// One area a preset changes.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct AreaChange {
    pub area: String,
    pub before: Vec<String>,
    pub after: Vec<String>,
}

/// What applying a preset does.
#[derive(Debug, Clone, PartialEq, Eq, Default, serde::Serialize)]
pub struct Plan {
    /// Every area whose list changes.
    pub areas: Vec<AreaChange>,
    /// The theme it selects, when it names one `tmuxy.conf` does not pin.
    pub theme: Option<String>,
    /// What it leaves alone because `ui.toml` (or `tmuxy.conf`, for the
    /// theme) sets it.
    pub pinned: Vec<String>,
    /// The state layer it writes.
    #[serde(skip)]
    pub state: LayoutFile,
}

/// What applying `chosen` would do, over `layers` (the plugins').
pub fn plan(dirs: &Layout, layers: &[Layer], registry: &Registry, chosen: Chosen<'_>) -> Plan {
    let current = ui_layout::load(dirs, layers).layout;
    let mut state = chosen.preset.layout.clone().unwrap_or_default();
    let own = format!("{}.", chosen.owner);
    let mut pinned = Vec::new();
    state.items.retain(|id, def| {
        // A preset's own items are defined in its plugin's layer; the state
        // only changes keys of items that exist.
        if def.kind.is_some() && id.starts_with(&own) {
            return false;
        }
        let free = !current.pinned.contains(id);
        if !free {
            pinned.push(format!("`{id}`"));
        }
        free
    });
    state.areas.retain(|area, patch| {
        let named = ui_layout::named_ids(patch).find(|id| current.pinned.contains(*id));
        let why = if current.pinned_areas.contains(area) {
            Some(format!("the list of `{area}`"))
        } else {
            named.map(|id| format!("`{id}` in `{area}`"))
        };
        pinned.extend(why.clone());
        why.is_none()
    });
    let after = ui_layout::load_with_state(dirs, layers, state.clone()).layout;
    let theme_pinned = conf_pins(dirs, ManagedOption::Theme);
    let theme = chosen.theme(registry);
    if theme.is_some() && theme_pinned {
        pinned.push("the theme (set in tmuxy.conf)".to_string());
    }
    Plan {
        areas: changes(&current, &after),
        theme: theme.filter(|_| !theme_pinned),
        pinned,
        state,
    }
}

fn conf_pins(dirs: &Layout, option: ManagedOption) -> bool {
    let conf = std::fs::read_to_string(dirs.user_conf()).unwrap_or_default();
    session::pinned_options_in(&conf).contains(&option.name())
}

fn changes(before: &ResolvedLayout, after: &ResolvedLayout) -> Vec<AreaChange> {
    let ids = |layout: &ResolvedLayout| -> BTreeMap<&str, Vec<String>> {
        layout
            .areas
            .iter()
            .map(|(area, list)| (*area, list.iter().map(|p| p.id.clone()).collect()))
            .collect()
    };
    let (was, now) = (ids(before), ids(after));
    ui_layout::AREAS
        .iter()
        .filter_map(|area| {
            let (b, a) = (was.get(area.id)?, now.get(area.id)?);
            (b != a).then(|| AreaChange {
                area: area.id.to_string(),
                before: b.clone(),
                after: a.clone(),
            })
        })
        .collect()
}

/// Write `plan`: the state layer, then the theme, which every running app
/// applies at the reload this asks for.
pub fn apply(dirs: &Layout, plan: &Plan) -> Result<()> {
    ui_layout::replace_state(dirs, &plan.state).map_err(|e| PluginError::Invalid(e.to_string()))?;
    if let Some(theme) = &plan.theme {
        session::write_managed_state_in(dirs, ManagedOption::Theme.remembering(theme))
            .map_err(|e| PluginError::io("writing the theme", e))?;
        session::request_reload(dirs).map_err(|e| PluginError::io("asking for a reload", e))?;
    }
    Ok(())
}
