//! `tmuxy preset export <name>`: the look you have now, minus the defaults,
//! as a plugin directory holding one preset.
//!
//! Your own `user.` items become the plugin's (`<name>.`); an `exec` item's
//! program is copied in when it is a file of your config dir, and wrapped in
//! a script under `bin/` otherwise, so every command stays inside the plugin.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

use super::super::registry::{Kind as Source, Registry};
use super::super::ui::layers_of;
use super::super::{is_valid_name, PluginError, Result, MANIFEST_FILE, TMUXY_VERSION};
use crate::paths::Layout;
use crate::ui_layout::{
    self, AreaPatch, ItemDef, Layer, LayoutFile, Origin, ResolvedLayout, CORE_PREFIX, USER_PREFIX,
};

/// What `export` wrote.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Exported {
    pub dir: PathBuf,
    /// The theme the preset selects.
    pub theme: Option<String>,
    /// The plugins it needs, by name.
    pub depends: Vec<String>,
    /// What could not go in, and why.
    pub notes: Vec<String>,
}

/// Write `<parent>/tmuxy-<name>/` from the layout and theme in force.
pub fn export(dirs: &Layout, registry: &Registry, name: &str, parent: &Path) -> Result<Exported> {
    if !is_valid_name(name) || name == super::super::USER_PLUGIN {
        return Err(PluginError::Invalid(format!(
            "{name:?}: a plugin name is lowercase letters, digits and '-', and not \"user\""
        )));
    }
    let dir = parent.join(format!("tmuxy-{name}"));
    if dir.exists() {
        return Err(PluginError::Invalid(format!(
            "{} already exists",
            dir.display()
        )));
    }
    let layers = layers_of(registry);
    let current = ui_layout::load(dirs, &layers).layout;
    let mut out = Out {
        name,
        dir: dir.clone(),
        config: dirs.config.clone(),
        files: BTreeMap::new(),
        notes: Vec::new(),
    };
    let layout = out.layout(&current, &base(&layers));
    let theme = crate::session::read_managed_state_in(dirs).theme;
    let mut needs: BTreeSet<String> = referenced_plugins(&layout, name);
    if let Some((plugin, _)) = theme.as_deref().and_then(|t| t.split_once("__")) {
        needs.insert(plugin.to_string());
    }
    let depends = out.depends(registry, &needs);
    let preset = toml::to_string(&layout).map_err(|e| PluginError::Invalid(e.to_string()))?;
    out.files
        .insert(format!("presets/{name}.toml"), (preset, false));
    out.files.insert(
        MANIFEST_FILE.to_string(),
        (manifest(name, &depends, theme.as_deref()), false),
    );
    out.write()?;
    Ok(Exported {
        dir,
        theme,
        depends: depends.into_iter().map(|(n, _)| n).collect(),
        notes: out.notes,
    })
}

/// The layout with no state and no `ui.toml`: what an export leaves out.
fn base(layers: &[Layer]) -> ResolvedLayout {
    let defaults = ui_layout::parse(ui_layout::DEFAULTS_TOML).unwrap_or_default();
    let mut all = vec![Layer {
        origin: Origin::Defaults,
        file: defaults.file,
        lines: defaults.lines,
    }];
    all.extend(layers.iter().cloned());
    ui_layout::resolve(&all)
}

fn referenced_plugins(layout: &LayoutFile, name: &str) -> BTreeSet<String> {
    let listed = layout.areas.values().flat_map(|p| p.items.iter().flatten());
    let keyed = layout.items.keys();
    listed
        .chain(keyed)
        .filter_map(|id| id.split_once('.').map(|(prefix, _)| prefix))
        .filter(|prefix| {
            ![CORE_PREFIX, USER_PREFIX, &format!("{name}.")].contains(&&*format!("{prefix}."))
        })
        .map(str::to_string)
        .collect()
}

fn quote(text: &str) -> String {
    toml::Value::String(text.to_string()).to_string()
}

fn manifest(name: &str, depends: &[(String, String)], theme: Option<&str>) -> String {
    let depends = match depends {
        [] => String::new(),
        list => {
            let entries: Vec<String> = list
                .iter()
                .map(|(n, source)| format!("{{ name = {}, source = {} }}", quote(n), quote(source)))
                .collect();
            format!("depends = [{}]\n", entries.join(", "))
        }
    };
    let theme = theme
        .map(|t| format!("theme = {}\n", quote(t)))
        .unwrap_or_default();
    format!(
        "# Written by `tmuxy preset export`: docs/PLUGINS-UI.md in the tmuxy repository.\n\
         [plugin]\napi = 1\nmin_tmuxy = {}\nname = {}\nversion = \"0.1.0\"\n\
         description = \"A tmuxy look\"\n{depends}\n\
         [[presets]]\nid = {}\ntitle = {}\nfile = {}\n{theme}",
        quote(TMUXY_VERSION),
        quote(name),
        quote(name),
        quote(name),
        quote(&format!("presets/{name}.toml")),
    )
}

/// An export being built: the files to write, by path inside the plugin,
/// and whether each is executable.
struct Out<'a> {
    name: &'a str,
    dir: PathBuf,
    config: PathBuf,
    files: BTreeMap<String, (String, bool)>,
    notes: Vec<String>,
}

impl Out<'_> {
    fn rename(&self, id: &str) -> String {
        match id.strip_prefix(USER_PREFIX) {
            Some(rest) => format!("{}.{rest}", self.name),
            None => id.to_string(),
        }
    }

    /// Every area whose list differs from `base`, whole; your items, and the
    /// keys you changed on the others'.
    fn layout(&mut self, current: &ResolvedLayout, base: &ResolvedLayout) -> LayoutFile {
        let mut file = LayoutFile::default();
        for (area, list) in &current.areas {
            let ids: Vec<String> = list.iter().map(|p| self.rename(&p.id)).collect();
            let was: Vec<String> = base
                .area(area)
                .unwrap_or_default()
                .iter()
                .map(|p| p.id.clone())
                .collect();
            if ids != was {
                let patch = AreaPatch {
                    items: Some(ids),
                    ..AreaPatch::default()
                };
                file.areas.insert(area.to_string(), patch);
            }
        }
        for (id, item) in &current.items {
            let mine = matches!(item.defined_by, Origin::User | Origin::State)
                || item.defined_by.plugin_name() == Some(super::super::USER_PLUGIN);
            let def = if mine {
                Some(self.own_item(id, item.def.clone()))
            } else {
                changed_keys(item)
            };
            if let Some(mut def) = def {
                def.items = def
                    .items
                    .map(|ids| ids.iter().map(|i| self.rename(i)).collect());
                file.items.insert(self.rename(id), def);
            }
        }
        file
    }

    /// One of your items, its program brought inside the plugin.
    fn own_item(&mut self, id: &str, mut def: ItemDef) -> ItemDef {
        if let Some(argv) = def.exec.take() {
            def.exec = Some(self.program(id, argv));
        }
        def
    }

    fn program(&mut self, id: &str, argv: Vec<String>) -> Vec<String> {
        let Some((program, args)) = argv.split_first() else {
            return argv;
        };
        let rel = Path::new(program.trim_start_matches("./"));
        let inside =
            program.contains('/') && rel.components().all(|c| matches!(c, Component::Normal(_)));
        if inside {
            if let Ok(text) = std::fs::read_to_string(self.config.join(rel)) {
                self.files.insert(rel.display().to_string(), (text, true));
                let mut moved = vec![rel.display().to_string()];
                moved.extend(args.iter().cloned());
                return moved;
            }
            self.notes.push(format!(
                "{id}: {program} could not be read; it is wrapped as it was"
            ));
        }
        let script = format!("bin/{}", self.rename(id).replace('.', "-"));
        let words: Vec<String> = argv.iter().map(|a| shell_word(a)).collect();
        let body = format!("#!/bin/sh\nexec {} \"$@\"\n", words.join(" "));
        self.files.insert(script.clone(), (body, true));
        vec![script]
    }

    fn depends(&mut self, registry: &Registry, needs: &BTreeSet<String>) -> Vec<(String, String)> {
        let mut out = Vec::new();
        for name in needs {
            match registry.get(name).map(|p| &p.kind) {
                Some(Source::Repo { slug, .. }) => out.push((name.clone(), slug.clone())),
                Some(_) => self.notes.push(format!(
                    "plugin {name:?} is linked here, not from a repository: add it to `depends` by hand"
                )),
                None => self.notes.push(format!("plugin {name:?} is not installed")),
            }
        }
        out
    }

    fn write(&self) -> Result<()> {
        for (rel, (text, executable)) in &self.files {
            let path = self.dir.join(rel);
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| PluginError::io(format!("creating {}", parent.display()), e))?;
            }
            crate::atomic_write::write_atomic(&path, text)
                .map_err(|e| PluginError::io(format!("writing {}", path.display()), e))?;
            #[cfg(unix)]
            if *executable {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
                    .map_err(|e| PluginError::io(format!("chmod {}", path.display()), e))?;
            }
        }
        Ok(())
    }
}

/// The keys of someone else's item that the state or `ui.toml` set.
fn changed_keys(item: &ui_layout::ResolvedItem) -> Option<ItemDef> {
    let Ok(serde_json::Value::Object(fields)) = serde_json::to_value(&item.def) else {
        return None;
    };
    let changed: serde_json::Map<String, serde_json::Value> = fields
        .into_iter()
        .filter(|(key, _)| key != "kind")
        .filter(|(key, _)| matches!(item.origins.get(key), Some(Origin::State | Origin::User)))
        .collect();
    if changed.is_empty() {
        return None;
    }
    serde_json::from_value(serde_json::Value::Object(changed)).ok()
}

/// `text` as one POSIX shell word.
fn shell_word(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}
