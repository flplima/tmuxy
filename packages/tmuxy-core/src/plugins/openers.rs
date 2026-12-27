//! Opening a file type with a plugin (`[[openers]]`, docs/PLUGIN-API-PAGES.md).
//!
//! `tmuxy open x.csv` asks [`choose`] which plugin shows a `.csv` file, runs
//! that opener's command on the file ([`produce`]) and keeps what it prints
//! in a data file of the preview's own ([`create_data`], [`replace_data`]),
//! which the plugin's page reads as `tmuxy.data`. The command is a program
//! the user accepted when the plugin was installed (docs/SECURITY-WIDGETS.md);
//! the file's content is untrusted input to it, and the page gets only the
//! JSON.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::invoke::{context_value, plugin_command, plugin_env, Context, Trigger};
use super::manifest::{resolve_page, Opener, BUILTIN_EXTENSIONS};
use super::registry::{Installed, Kind, Registry};
use super::runner::{self, MAX_STDOUT_BYTES};
use super::{log, private_dir};
use crate::paths::Layout;

/// How long an opener's command may take (the `timeout` callers pass).
pub const TIMEOUT: Duration = Duration::from_secs(10);
/// The last of its stderr a failure shows.
const STDERR_TAIL_LINES: usize = 10;
/// The folder, inside a plugin's state dir, the data files go in.
const DATA_FOLDER: &str = "openers";
/// A data file's name inside its own folder.
const DATA_NAME: &str = "data.json";

/// Why a file was not opened.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenError(pub String);

impl std::fmt::Display for OpenError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// The lowercase last extension of a file's name.
pub fn extension_of(file: &Path) -> Option<String> {
    file.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
}

/// A plugin that opens an extension, and the opener that does.
#[derive(Debug, Clone, Copy)]
pub struct Claim<'r> {
    pub plugin: &'r Installed,
    pub opener: &'r Opener,
}

/// Every claim on `extension` that runs on this platform, in the registry's
/// order: the user's own plugin first.
pub fn claims<'r>(registry: &'r Registry, extension: &str) -> Vec<Claim<'r>> {
    registry
        .plugins
        .iter()
        .filter(|p| p.manifest.runs_here())
        .flat_map(|plugin| {
            plugin
                .manifest
                .openers_here()
                .filter(|o| o.claims(extension))
                .map(move |opener| Claim { plugin, opener })
        })
        .collect()
}

/// Every claimed extension and the plugins that claim it, sorted.
pub fn all_claims(registry: &Registry) -> BTreeMap<String, Vec<String>> {
    let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for plugin in registry.plugins.iter().filter(|p| p.manifest.runs_here()) {
        for opener in plugin.manifest.openers_here() {
            for extension in &opener.extensions {
                let names = out.entry(extension.clone()).or_default();
                if !names.contains(&plugin.name) {
                    names.push(plugin.name.clone());
                }
            }
        }
    }
    out
}

/// Which plugin opens a file.
#[derive(Debug, Clone)]
pub enum Choice<'r> {
    /// tmuxy shows it itself.
    Builtin,
    /// No plugin claims the type.
    Nobody,
    One(Claim<'r>),
    /// Several claim it and nothing decides: the caller asks, or refuses.
    Several(Vec<Claim<'r>>),
}

/// The first rule that applies: tmuxy's own types, `with`, the user's own
/// plugin, the kept `pick`, the only claim, else several (or none).
pub fn choose<'r>(
    registry: &'r Registry,
    picks: &BTreeMap<String, String>,
    extension: &str,
    with: Option<&str>,
) -> Result<Choice<'r>, OpenError> {
    if BUILTIN_EXTENSIONS.contains(&extension) {
        return Ok(Choice::Builtin);
    }
    let found = claims(registry, extension);
    if let Some(name) = with {
        if registry.get(name).is_none() {
            return Err(OpenError(format!("no plugin named {name:?} is installed")));
        }
        return found
            .into_iter()
            .find(|c| c.plugin.name == name)
            .map(Choice::One)
            .ok_or_else(|| OpenError(format!("plugin {name:?} does not open .{extension} files")));
    }
    if let Some(own) = found.iter().find(|c| c.plugin.kind == Kind::User) {
        return Ok(Choice::One(*own));
    }
    let kept = picks
        .get(extension)
        .and_then(|name| found.iter().find(|c| &c.plugin.name == name));
    if let Some(kept) = kept {
        return Ok(Choice::One(*kept));
    }
    Ok(match found.len() {
        0 => Choice::Nobody,
        1 => Choice::One(found[0]),
        _ => Choice::Several(found),
    })
}

/// The real path of the opener's page, links resolved and checked again.
pub fn page_path(claim: &Claim<'_>) -> Result<PathBuf, OpenError> {
    resolve_page(&claim.plugin.root, &claim.opener.page)
        .map_err(|e| OpenError(format!("the page {}: {e}", claim.opener.page)))
}

fn tail(stderr: &str) -> String {
    let lines: Vec<&str> = stderr.lines().collect();
    let from = lines.len().saturating_sub(STDERR_TAIL_LINES);
    lines[from..].join("\n")
}

/// Run the opener's command on `file` (an absolute path, last in its argv):
/// the one JSON value it prints, as text. Each run is one line in the
/// plugin's log.
pub fn produce(
    dirs: &Layout,
    claim: &Claim<'_>,
    file: &Path,
    pane: &str,
    timeout: Duration,
) -> Result<String, OpenError> {
    let (plugin, opener) = (claim.plugin, claim.opener);
    let label = format!("open {}:{} {}", plugin.name, opener.page, file.display());
    let result = run(dirs, claim, file, pane, timeout);
    let line = match &result {
        Ok(_) => format!("{label} ok"),
        Err(e) => format!("{label} failed: {e}"),
    };
    log::append(dirs, &plugin.name, &line);
    result
}

fn run(
    dirs: &Layout,
    claim: &Claim<'_>,
    file: &Path,
    pane: &str,
    timeout: Duration,
) -> Result<String, OpenError> {
    let (plugin, opener) = (claim.plugin, claim.opener);
    let fail = |e: &dyn std::fmt::Display| OpenError(e.to_string());
    let mut context = context_value(
        dirs,
        plugin,
        Context {
            action: None,
            trigger: Trigger::Open,
            pane,
            info: None,
            selection_file: None,
            link: None,
        },
    )
    .map_err(|e| fail(&e))?;
    context["file"] = file.display().to_string().into();
    context["page"] = opener.page.clone().into();
    let mut cmd = plugin_command(plugin, &opener.command).map_err(|e| fail(&e))?;
    cmd.arg(file)
        .envs(plugin_env(dirs, plugin, pane, context.to_string()).map_err(|e| fail(&e))?);
    let ran = runner::run(cmd, None, Instant::now() + timeout, timeout).map_err(OpenError)?;
    if ran.status != 0 {
        let said = tail(&ran.stderr);
        let said = if said.is_empty() {
            String::new()
        } else {
            format!(":\n{said}")
        };
        return Err(OpenError(format!(
            "{} exited with status {}{said}",
            opener.command[0], ran.status
        )));
    }
    if ran.stdout_cut {
        return Err(OpenError(format!(
            "{} printed more than {MAX_STDOUT_BYTES} bytes",
            opener.command[0]
        )));
    }
    let text = ran.stdout.trim();
    serde_json::from_str::<serde_json::Value>(text).map_err(|e| {
        OpenError(format!(
            "{} did not print one JSON value: {e}",
            opener.command[0]
        ))
    })?;
    Ok(text.to_string())
}

fn data_root(dirs: &Layout, plugin: &str) -> PathBuf {
    dirs.plugin_state(plugin).join(DATA_FOLDER)
}

/// A data file of its own for one preview: a new folder under the plugin's
/// state dir, named by a random token, so two panes or two tmux servers
/// never share one. Written by renaming a finished file over it.
pub fn create_data(
    dirs: &Layout,
    plugin: &str,
    text: &str,
) -> Result<(PathBuf, PathBuf), OpenError> {
    let dir = data_root(dirs, plugin).join(crate::random::token());
    private_dir(&dir).map_err(|e| OpenError(e.to_string()))?;
    let file = dir.join(DATA_NAME);
    crate::private_files::replace(&file, text)
        .map_err(|e| OpenError(format!("writing {}: {e}", file.display())))?;
    Ok((dir, file))
}

/// A data file [`create_data`] made, written again.
pub fn replace_data(dirs: &Layout, plugin: &str, file: &Path, text: &str) -> Result<(), OpenError> {
    let ours = file.file_name().is_some_and(|n| n == DATA_NAME)
        && file
            .parent()
            .and_then(Path::parent)
            .is_some_and(|root| root == data_root(dirs, plugin));
    if !ours {
        return Err(OpenError(format!(
            "{} is not a data file tmuxy made for {plugin}",
            file.display()
        )));
    }
    crate::private_files::replace(file, text)
        .map_err(|e| OpenError(format!("writing {}: {e}", file.display())))
}
