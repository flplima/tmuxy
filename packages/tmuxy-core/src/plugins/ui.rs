//! The plugins' part of the layout (docs/PLUGINS-UI.md): each installed
//! plugin's `[ui]` table is a layer between the defaults and the state, and
//! its `exec` items and `list` panels run in its directory with its
//! environment.
//!
//! `crate::ui_layout` merges layers it is handed; this is where the plugin
//! layers come from, so every reader of the layout goes through [`load`].

use std::path::PathBuf;

use super::invoke::{context_value, plugin_env, Context, Trigger};
use super::registry::{resolve_command, Registry};
use crate::paths::Layout;
use crate::session::ConfigProblem;
use crate::ui_layout::{self, ActionInfo, Edit, EditError, Layer, Loaded, Origin, ResolvedLayout};

/// The layer of every plugin in `registry` that runs here and has one, in
/// its order (the user's own first).
pub fn layers_of(registry: &Registry) -> Vec<Layer> {
    registry
        .plugins
        .iter()
        .filter(|p| p.manifest.runs_here())
        .filter_map(|p| {
            let file = p.manifest.ui_layer();
            (!file.is_empty()).then(|| Layer {
                origin: Origin::plugin(&p.name),
                file,
                lines: p
                    .manifest
                    .ui
                    .as_ref()
                    .map(|ui| ui.lines.clone())
                    .unwrap_or_default(),
            })
        })
        .collect()
}

/// The plugin layers of the plugins installed in `dirs`.
pub fn layers(dirs: &Layout) -> Vec<Layer> {
    Registry::load(dirs)
        .map(|registry| layers_of(&registry))
        .unwrap_or_default()
}

/// Every layer, the plugins' included, merged.
pub fn load(dirs: &Layout) -> Loaded {
    ui_layout::load(dirs, &layers(dirs))
}

/// [`ui_layout::edit`] over the plugins' layers.
pub fn edit(dirs: &Layout, change: Edit) -> Result<ResolvedLayout, EditError> {
    ui_layout::edit(dirs, &layers(dirs), change)
}

/// [`ui_layout::check`] over the plugins' layers.
pub fn check(
    dirs: &Layout,
    actions: &[ActionInfo],
) -> Option<(std::path::PathBuf, Vec<ConfigProblem>)> {
    ui_layout::check(dirs, &layers(dirs), actions)
}

/// How a plugin's `exec` item or `list` panel runs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginRun {
    /// The plugin's directory.
    pub cwd: PathBuf,
    /// The item's argv, its program resolved inside the plugin.
    pub argv: Vec<String>,
    /// The plugin's environment (docs/PLUGIN-API.md), `trigger: "ui"`.
    pub env: Vec<(String, String)>,
}

/// How the item `id` (`<plugin>.<name>`) runs `argv`: `None` when no
/// plugin here owns the prefix, an error when its program is not a file
/// inside the plugin.
pub fn plugin_run(
    dirs: &Layout,
    registry: &Registry,
    id: &str,
    argv: &[String],
) -> Option<Result<PluginRun, String>> {
    let (name, _) = id.split_once('.')?;
    let plugin = registry
        .plugins
        .iter()
        .find(|p| p.name == name && p.manifest.runs_here())?;
    let run = || -> super::Result<PluginRun> {
        let program = resolve_command(&plugin.root, argv)?;
        let mut context = context_value(
            dirs,
            plugin,
            Context {
                action: None,
                trigger: Trigger::Ui,
                pane: "",
                info: None,
                selection_file: None,
                link: None,
            },
        )?;
        context["item"] = id.into();
        let mut resolved = vec![program.display().to_string()];
        resolved.extend(argv.iter().skip(1).cloned());
        Ok(PluginRun {
            cwd: plugin.root.clone(),
            argv: resolved,
            env: plugin_env(dirs, plugin, "", context.to_string())?,
        })
    };
    Some(run().map_err(|e| e.to_string()))
}
