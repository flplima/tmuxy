//! `tmuxy plugin open-with`: which plugin opens a file type several claim
//! (`[[openers]]`), kept in `plugins.json` without a question.

use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::lockfile::Lockfile;
use tmuxy_core::plugins::openers;
use tmuxy_core::plugins::registry::Registry;

use super::{say, usage, Failure, Outcome};

pub(super) fn open_with(
    dirs: &Layout,
    extension: Option<String>,
    plugin: Option<String>,
    unset: bool,
    json: bool,
) -> Outcome {
    let registry = Registry::load(dirs)?;
    let mut lock = Lockfile::load(dirs)?;
    let Some(extension) = extension else {
        if plugin.is_some() || unset {
            return Err(usage("name the extension: open-with <ext> <plugin>"));
        }
        return Ok(list(&registry, &lock, json));
    };
    let extension = extension.trim_start_matches('.').to_ascii_lowercase();
    match (plugin, unset) {
        (None, true) => {
            lock.open_with.remove(&extension);
            lock.save(dirs)?;
            say(json, format!("forgot the pick for .{extension}"));
            Ok(serde_json::json!({ "extension": extension, "unset": true }))
        }
        (Some(plugin), false) => {
            let claimed = openers::claims(&registry, &extension)
                .iter()
                .any(|c| c.plugin.name == plugin);
            if !claimed {
                return Err(Failure {
                    code: 1,
                    message: format!("plugin {plugin:?} does not open .{extension} files"),
                });
            }
            lock.open_with.insert(extension.clone(), plugin.clone());
            lock.save(dirs)?;
            say(json, format!(".{extension} files open with {plugin}"));
            Ok(serde_json::json!({ "extension": extension, "plugin": plugin }))
        }
        (None, false) => Err(usage("name the plugin, or pass --unset")),
        (Some(_), true) => Err(usage("--unset takes no plugin")),
    }
}

/// Every claimed extension, its plugins and the pick.
fn list(registry: &Registry, lock: &Lockfile, json: bool) -> serde_json::Value {
    let claimed = openers::all_claims(registry);
    for (extension, plugins) in &claimed {
        let pick = lock
            .open_with
            .get(extension)
            .filter(|p| plugins.contains(p));
        let kept = pick.map(|p| format!("  (kept: {p})")).unwrap_or_default();
        say(json, format!(".{extension}  {}{kept}", plugins.join(", ")));
    }
    let rows: Vec<serde_json::Value> = claimed
        .iter()
        .map(|(extension, plugins)| {
            serde_json::json!({
                "extension": extension,
                "plugins": plugins,
                "pick": lock.open_with.get(extension).filter(|p| plugins.contains(p)),
            })
        })
        .collect();
    serde_json::json!({ "extensions": rows })
}
