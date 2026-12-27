//! The command line and the install gate over `tmuxy_core::plugins`
//! (docs/PLUGINS.md).
//!
//! Every verb runs as a plain process, so the gate can ask on the terminal
//! and `action --wait` waits in the caller's own process. What changes tmux
//! (opening a surface, publishing the inventory) goes through a `run-shell`
//! of its own (`tmuxy_core::run_shell`, docs/TMUX.md).

use std::path::PathBuf;

use tmuxy_core::paths::Layout;

use crate::cli_json;
use tmuxy_core::plugins::invoke::{self, OpenRequest, Trigger};
use tmuxy_core::plugins::registry::Registry;
use tmuxy_core::plugins::{log, PluginError};

mod check_warn;
mod config;
mod gate;
mod graph;
mod guard;
mod info;
mod install;
mod manage;
mod open_with;
use gate::Answer;
use info::{check, list, new, path, search, show_log};
use install::install;
use manage::{remove, update};

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_openers;

#[derive(clap::Args, Debug)]
pub struct PluginArgs {
    #[command(subcommand)]
    verb: PluginCommand,
    /// Answer in JSON.
    #[arg(long, short = 'j', global = true)]
    json: bool,
}

#[derive(clap::Subcommand, Debug)]
enum PluginCommand {
    /// Install a plugin by its index name, from GitHub
    /// (owner/repo[/subdir][@ref]), or link a local directory (--path). With neither, install exactly what
    /// plugins.json lists.
    Install {
        source: Option<String>,
        /// Link a local directory: used in place, edits apply at once.
        #[arg(long, value_name = "DIR", conflicts_with = "source")]
        path: Option<PathBuf>,
        /// Do not ask (no terminal): needs a --sha for every commit fetched.
        #[arg(long)]
        yes: bool,
        /// A commit you reviewed, for --yes: once per commit the gate shows
        /// (the plugin's and each new dependency's), or comma-separated.
        #[arg(long, value_name = "COMMIT", value_delimiter = ',')]
        sha: Vec<String>,
    },
    /// The installed plugins.
    List,
    /// Move plugins to the latest commit of the ref they follow; asks again.
    Update {
        name: Option<String>,
        #[arg(long)]
        yes: bool,
        #[arg(long, value_name = "COMMIT", value_delimiter = ',')]
        sha: Vec<String>,
    },
    /// Uninstall a plugin. Its config dir stays unless --purge.
    Remove {
        name: String,
        #[arg(long)]
        purge: bool,
        /// Also remove the plugins that depend on it.
        #[arg(long)]
        force: bool,
    },
    /// Run an action (<plugin>:<id>) on a pane, in the surface it declares.
    Action {
        target: String,
        /// The pane it is about (default: the caller's).
        #[arg(long, value_name = "PANE")]
        pane: Option<String>,
        /// Wait for the command to exit, and exit with its status.
        #[arg(long)]
        wait: bool,
        /// A token prepared by the server (menu actions with a selection).
        #[arg(long, hide = true)]
        token: Option<String>,
        #[arg(long, hide = true, value_enum, default_value = "action")]
        trigger: TriggerArg,
        /// Extra arguments for the command, after `--`.
        #[arg(last = true)]
        args: Vec<String>,
    },
    /// A plugin's log: what ran, and how it exited.
    Log {
        name: String,
        /// Keep printing as it grows.
        #[arg(short, long)]
        follow: bool,
    },
    /// Validate a plugin directory's manifest and commands.
    Check {
        #[arg(default_value = ".")]
        dir: PathBuf,
    },
    /// Write a new plugin, tmuxy-<name>/, to start from.
    New {
        name: String,
        /// A preset plugin instead: a layout, a theme and an item that
        /// runs (`tmuxy preset apply <name>:<name>` once installed).
        #[arg(long)]
        preset: bool,
    },
    /// A plugin's settings: list them, read one, or set one (a secret with
    /// no value is read from the terminal).
    Config {
        name: String,
        key: Option<String>,
        value: Option<String>,
        /// Put the setting back to its default.
        #[arg(long)]
        unset: bool,
    },
    /// Where a plugin is installed (for a plugin that depends on it).
    Path { name: String },
    /// Search the plugin index (repositories with the `tmuxy-plugin` topic).
    Search { query: Vec<String> },
    /// Ask every installed plugin's guards before a pane or a tab closes:
    /// prints their objections, one a line; exits 1 when there are any.
    Guard {
        /// `pane.close` or `tab.close`.
        #[arg(value_parser = ["pane.close", "tab.close"])]
        event: String,
        /// The pane closing, or the tab (or a pane in it).
        target: String,
    },
    /// Which plugin opens a file type several claim (`[[openers]]`): list the
    /// types and picks, keep one, or forget it. `tmuxy open` asks once, and
    /// keeps the answer.
    OpenWith {
        /// The extension, without its dot.
        extension: Option<String>,
        /// The plugin that opens it from now on.
        plugin: Option<String>,
        /// Forget the pick for the extension.
        #[arg(long)]
        unset: bool,
    },
    /// Run an action's command in the pane `action` opened. Internal.
    #[command(hide = true)]
    Exec {
        name: String,
        action: String,
        token: String,
    },
    /// Any other word: an installed plugin's `[[cli]]` verb and its arguments.
    #[command(external_subcommand)]
    Verb(Vec<String>),
}

#[derive(clap::ValueEnum, Clone, Copy, Debug)]
enum TriggerArg {
    Action,
    Menu,
    /// A plugin's `[[keys]]` binding (`plugins::keys::binding_command`).
    Key,
}

#[derive(Debug)]
struct Failure {
    code: i32,
    message: String,
}

impl From<PluginError> for Failure {
    fn from(e: PluginError) -> Self {
        Failure {
            code: e.exit_code(),
            message: e.to_string(),
        }
    }
}

fn usage(message: impl Into<String>) -> Failure {
    Failure {
        code: 2,
        message: message.into(),
    }
}

type Outcome = Result<serde_json::Value, Failure>;

pub fn run(args: PluginArgs) {
    let dirs = Layout::current();
    let json = args.json;
    let result = match args.verb {
        PluginCommand::Install {
            source,
            path,
            yes,
            sha,
        } => install(&dirs, source, path, &Answer { yes, sha }, json),
        PluginCommand::List => list(&dirs, json),
        PluginCommand::Update { name, yes, sha } => update(&dirs, name, &Answer { yes, sha }, json),
        PluginCommand::Remove { name, purge, force } => remove(&dirs, &name, purge, force, json),
        PluginCommand::Action {
            target,
            pane,
            wait,
            token,
            trigger,
            args,
        } => action(&dirs, &target, pane, wait, token, trigger, args, json),
        PluginCommand::Log { name, follow } => show_log(&dirs, &name, follow),
        PluginCommand::Check { dir } => check(&dir, json),
        PluginCommand::New { name, preset } => new(&name, preset, json),
        PluginCommand::Config {
            name,
            key,
            value,
            unset,
        } => config::config(&dirs, &name, key, value, unset, json),
        PluginCommand::Path { name } => path(&dirs, &name, json),
        PluginCommand::Search { query } => search(&query, json),
        PluginCommand::Guard { event, target } => guard::guard(&dirs, &event, &target, json),
        PluginCommand::OpenWith {
            extension,
            plugin,
            unset,
        } => open_with::open_with(&dirs, extension, plugin, unset, json),
        PluginCommand::Exec {
            name,
            action,
            token,
        } => std::process::exit(invoke::exec(&dirs, &name, &action, &token)),
        PluginCommand::Verb(words) => run_cli_verb(&dirs, &words),
    };
    let answer = cli_json::Answer::new(json);
    match result {
        Ok(value) if json && !value.is_null() => {
            let fields: Vec<(&str, String)> = value
                .as_object()
                .into_iter()
                .flatten()
                .map(|(name, value)| (name.as_str(), value.to_string()))
                .collect();
            answer.done(&fields, "");
        }
        Ok(_) => {}
        Err(failure) => answer.exit(failure.code, &failure.message),
    }
}

fn say(json: bool, text: impl AsRef<str>) {
    if !json {
        println!("{}", text.as_ref());
    }
}

/// `<plugin>:<id>`.
fn split_target(target: &str) -> Result<(String, String), Failure> {
    target
        .split_once(':')
        .filter(|(p, a)| {
            tmuxy_core::plugins::is_valid_name(p) && tmuxy_core::plugins::is_valid_name(a)
        })
        .map(|(p, a)| (p.to_string(), a.to_string()))
        .ok_or_else(|| usage(format!("{target:?}: name an action as <plugin>:<id>")))
}

#[allow(clippy::too_many_arguments)]
fn action(
    dirs: &Layout,
    target: &str,
    pane: Option<String>,
    wait: bool,
    token: Option<String>,
    trigger: TriggerArg,
    args: Vec<String>,
    json: bool,
) -> Outcome {
    let (plugin, action) = split_target(target)?;
    let trigger = match trigger {
        TriggerArg::Action => Trigger::Action,
        TriggerArg::Menu => Trigger::Menu,
        TriggerArg::Key => Trigger::Key,
    };
    let pane = pane
        .or_else(tmuxy_core::run_shell::caller_pane)
        .filter(|p| invoke::is_pane_id(p))
        .ok_or_else(|| usage("no pane to act on: pass --pane %<id>, or run it in a pane"))?;
    let request = OpenRequest {
        plugin: plugin.clone(),
        action: action.clone(),
        pane: pane.clone(),
        trigger,
        token,
        args,
        wait,
    };
    let opened = match invoke::open(dirs, &request) {
        Ok(opened) => opened,
        Err(e) => {
            if tmuxy_core::plugins::is_valid_name(&plugin) {
                log::append(
                    dirs,
                    &plugin,
                    &format!("open {plugin}:{action} failed: {e}"),
                );
            }
            // A menu item or a key gives no terminal to print to: the status line says.
            if trigger != Trigger::Action {
                invoke::notify_failure(dirs, &pane, &plugin, &e.to_string());
            }
            return Err(e.into());
        }
    };
    if wait {
        let status = match &opened.pane {
            Some(pane) => invoke::wait(dirs, &opened.token, pane),
            None => 1,
        };
        if json {
            if status == 0 {
                println!(
                    "{}",
                    serde_json::json!({ "ok": true, "pane": opened.pane, "status": 0 })
                );
            } else {
                let error = format!("{plugin}:{action} exited with status {status}");
                let fields = [
                    ("pane", serde_json::json!(opened.pane).to_string()),
                    ("status", status.to_string()),
                ];
                cli_json::Answer::new(true).fail_with(status, &error, &fields);
            }
        }
        std::process::exit(status);
    }
    say(json, opened.pane.clone().unwrap_or_default());
    Ok(serde_json::json!({
        "pane": opened.pane,
        "surface": opened.surface.as_str(),
    }))
}

/// `tmuxy plugin <verb> [args…]`: the plugin's command, run in place of this
/// process so its input, output and exit status are the caller's. A word no
/// plugin has is a bad command line, like any unknown subcommand.
fn run_cli_verb(dirs: &Layout, words: &[String]) -> Outcome {
    let (verb, args) = words.split_first().ok_or_else(|| usage("no command"))?;
    let known = Registry::load(dirs).is_ok_and(|r| r.verb(verb).is_some());
    if !known {
        return Err(usage(format!(
            "{verb:?} is neither a `tmuxy plugin` command nor an installed plugin's \
             (`tmuxy plugin --help`, `tmuxy plugin list`)"
        )));
    }
    let mut cmd = invoke::cli_command(dirs, verb, args)?;
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let e = cmd.exec();
        Err(PluginError::io(format!("running tmuxy plugin {verb}"), e).into())
    }
}
