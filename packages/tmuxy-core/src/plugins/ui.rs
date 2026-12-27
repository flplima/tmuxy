//! The plugins' part of the layout (docs/PLUGINS-UI.md): each installed
//! plugin's `[ui]` table is a layer between the defaults and the state, and
//! its `exec` items and `list` and `pane` panels run in its directory with
//! its environment.
//!
//! `crate::ui_layout` merges layers it is handed; this is where the plugin
//! layers come from, so every reader of the layout goes through [`load`].

use std::path::PathBuf;

use super::invoke::{context_value, plugin_env, Context, Trigger};
use super::manifest::{data_problem, resolve_page};
use super::registry::{resolve_command, Installed, Registry};
use crate::paths::Layout;
use crate::session::ConfigProblem;
use crate::ui_layout::{
    self, ActionInfo, Edit, EditError, Kind, Layer, Loaded, Origin, ResolvedLayout, View,
};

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

/// How a plugin's `exec` item, or `list`, `pane` or `page` panel, runs.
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
    let plugin = owner(registry, id)?;
    Some(run_in(dirs, plugin, id, argv).map_err(|e| e.to_string()))
}

/// The installed plugin that runs here and owns `id`'s prefix.
fn owner<'a>(registry: &'a Registry, id: &str) -> Option<&'a Installed> {
    let (name, _) = id.split_once('.')?;
    registry
        .plugins
        .iter()
        .find(|p| p.name == name && p.manifest.runs_here())
}

fn run_in(
    dirs: &Layout,
    plugin: &Installed,
    id: &str,
    argv: &[String],
) -> super::Result<PluginRun> {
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
}

/// The program that previews a page (`tmuxy open`).
const PREVIEW_WIDGET: &str = "tmuxy-widget-preview";

/// Where a `page` panel's data file `file` is, in the plugin's state dir
/// `state`. The state dir and the folders `file` names are made, owner-only,
/// so the plugin can write the file later: it need not be there yet. Each
/// folder on the way is resolved before the next is made, and one that leads
/// out of the state dir stops the start.
fn data_file(state: &std::path::Path, file: &str) -> Result<PathBuf, String> {
    if let Some(why) = data_problem(file) {
        return Err(format!("data: {why}"));
    }
    super::private_dir(state).map_err(|e| e.to_string())?;
    let resolve = |dir: &std::path::Path| {
        dir.canonicalize()
            .map_err(|e| format!("resolving {}: {e}", dir.display()))
    };
    let root = resolve(state)?;
    let file = std::path::Path::new(file);
    let mut folder = root.clone();
    for name in file.parent().into_iter().flat_map(|p| p.components()) {
        let next = folder.join(name);
        if std::fs::symlink_metadata(&next).is_err() {
            new_private_dir(&next)?;
        }
        folder = resolve(&next)?;
        if !folder.starts_with(&root) || !folder.is_dir() {
            return Err(format!(
                "data {:?} leads out of the plugin's state dir, to {}",
                file.display(),
                folder.display()
            ));
        }
    }
    Ok(folder.join(file.file_name().unwrap_or_default()))
}

/// One new directory, owner-only; its parent is there.
fn new_private_dir(dir: &std::path::Path) -> Result<(), String> {
    let mut builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder
        .create(dir)
        .map_err(|e| format!("creating {}: {e}", dir.display()))
}

/// How the plugin panel `id` starts in its own pane (`tmuxy ui panel-run`,
/// docs/PLUGINS-UI.md): a `pane` panel's argv as [`plugin_run`] resolves
/// it, a `page` panel's file in the preview widget. Read from the plugin's
/// own manifest at every start, so a plugin removed since, or a panel it no
/// longer has, starts nothing, and `ui.toml` cannot change what it runs.
pub fn panel_start(dirs: &Layout, id: &str) -> Result<PluginRun, String> {
    let registry = Registry::load(dirs).map_err(|e| e.to_string())?;
    let plugin = owner(&registry, id)
        .ok_or_else(|| format!("{id:?} is no panel of a plugin installed here"))?;
    let layer = plugin.manifest.ui_layer();
    let def = layer
        .items
        .get(id)
        .filter(|def| def.kind == Some(Kind::Panel))
        .ok_or_else(|| format!("plugin {:?} has no panel {id:?}", plugin.name))?;
    let run = match (def.panel_view(), &def.exec, &def.page) {
        (View::Pane, Some(argv), _) => run_in(dirs, plugin, id, argv).map_err(|e| e.to_string())?,
        (View::Page, _, Some(file)) => {
            let page = resolve_page(&plugin.root, file)?;
            let mut argv = vec![dirs.scripts().join(PREVIEW_WIDGET).display().to_string()];
            if let Some(data) = &def.data {
                let data = data_file(&dirs.plugin_state(&plugin.name), data)?;
                argv.extend(["--data".to_string(), data.display().to_string()]);
            }
            argv.push(page.display().to_string());
            PluginRun {
                cwd: plugin.root.clone(),
                argv,
                env: Vec::new(),
            }
        }
        _ => return Err(format!("{id:?} is not a `pane` or `page` panel")),
    };
    super::log::append(dirs, &plugin.name, &format!("start panel {id}"));
    Ok(run)
}
