//! Running an action: open its surface, and run its command inside it.
//!
//! Two steps, so that no data ever rides a command line. A pane's command is
//! a string tmux hands to `$SHELL -c`, so it carries only names and an
//! invocation token from a fixed alphabet:
//!
//! 1. [`open`] (`tmuxy plugin action`, in the caller's process) writes the
//!    token file `.run/<token>.json` (owner-only) with everything the command
//!    should know (the target pane, its cwd, the selection) and opens the
//!    action's surface running `tmuxy plugin exec <plugin> <action> <token>`,
//!    the one tmux command list that changes anything going through
//!    `run-shell` (`run_shell`).
//! 2. [`exec`], the new pane's process, reads the token once (and deletes
//!    it), puts the selection in a file, sets the plugin's environment and
//!    runs the declared argv directly (`Command::new`, never a shell), with the
//!    plugin's directory as its working directory.
//!
//! The selection the client sends with a menu action reaches the token
//! through [`prepare`], which the web and desktop servers call
//! (`prepare_plugin_action`).

mod surface;
mod token;

pub use surface::{
    announce_options, announcement, exec_command_line, job_argv, notify_failure, open,
    pane_running, surface_argv, wait, OpenRequest, Opened, Target,
};
pub use token::{is_pane_id, prepare, status_path, PaneInfo, Token, Trigger, MAX_SELECTION_BYTES};

use std::path::Path;

use super::manifest::{Action, Surface};
use super::registry::{resolve_command, Installed, Registry};
use super::{private_dir, PluginError, Result};
use crate::paths::Layout;
use token::{selection_path, stderr_path};

#[derive(Debug, Clone, Copy)]
pub struct Context<'a> {
    pub action: Option<&'a str>,
    pub trigger: Trigger,
    pub pane: &'a str,
    pub info: Option<&'a PaneInfo>,
    pub selection_file: Option<&'a Path>,
    pub link: Option<&'a super::links::LinkInfo>,
}

/// `TMUXY_PLUGIN_CONTEXT_JSON`: the target pane, what started the command,
/// the link a click matched, and the settings in force (never a secret one).
pub fn context_json(dirs: &Layout, plugin: &Installed, ctx: Context<'_>) -> Result<String> {
    Ok(context_value(dirs, plugin, ctx)?.to_string())
}

/// [`context_json`] as a value, for a caller that adds fields of its own.
pub fn context_value(
    dirs: &Layout,
    plugin: &Installed,
    ctx: Context<'_>,
) -> Result<serde_json::Value> {
    let info = ctx.info.cloned().unwrap_or_default();
    let mut context = serde_json::json!({
        "plugin": plugin.name,
        "trigger": ctx.trigger.as_str(),
        "pane": { "id": ctx.pane, "cwd": info.cwd, "command": info.command },
        "tab": info.tab,
        "session": info.session,
        "settings": super::settings::context_values(dirs, plugin)?,
    });
    if let Some(action) = ctx.action {
        context["action"] = action.into();
    }
    if let Some(file) = ctx.selection_file {
        context["selection_file"] = file.display().to_string().into();
    }
    if let Some(link) = ctx.link {
        context["link"] = serde_json::to_value(link).unwrap_or_default();
    }
    Ok(context)
}

/// The environment every plugin command gets (docs/PLUGIN-API.md).
pub fn plugin_env(
    dirs: &Layout,
    plugin: &Installed,
    pane: &str,
    context: String,
) -> Result<Vec<(String, String)>> {
    let config = dirs.plugin_config(&plugin.name);
    let state = dirs.plugin_state(&plugin.name);
    private_dir(&config)?;
    private_dir(&state)?;
    Ok(vec![
        ("TMUXY_PLUGIN_NAME".into(), plugin.name.clone()),
        ("TMUXY_PLUGIN_DIR".into(), plugin.root.display().to_string()),
        (
            "TMUXY_PLUGIN_CONFIG_DIR".into(),
            config.display().to_string(),
        ),
        ("TMUXY_PLUGIN_STATE_DIR".into(), state.display().to_string()),
        ("TMUXY_TARGET_PANE".into(), pane.to_string()),
        ("TMUXY_PLUGIN_CONTEXT_JSON".into(), context),
    ])
}

/// A declared argv (an action's, a guard's) as a command: `argv[0]` checked
/// inside the plugin again, run directly, in the plugin's directory.
pub fn plugin_command(plugin: &Installed, argv: &[String]) -> Result<std::process::Command> {
    let program = resolve_command(&plugin.root, argv)?;
    let mut cmd = crate::process::command(program);
    cmd.args(&argv[1..]).current_dir(&plugin.root);
    Ok(cmd)
}

fn command_for(
    plugin: &Installed,
    action: &Action,
    extra: &[String],
) -> Result<std::process::Command> {
    let mut cmd = plugin_command(plugin, &action.command)?;
    cmd.args(extra);
    Ok(cmd)
}

/// Run an action's command as the process of the pane [`open`] made, and
/// return its exit status. Never returns an `Err`: what went wrong is
/// printed in the pane and logged, so the user sees it there; with no pane
/// (`surface = "none"`), the target's status line says it.
pub fn exec(dirs: &Layout, name: &str, action_id: &str, token_id: &str) -> i32 {
    let target = Token::read(dirs, token_id).map(|t| t.pane);
    let (status, waited, problem) = match exec_inner(dirs, name, action_id, token_id) {
        Ok(ran) => (ran.status, ran.waited, ran.problem),
        Err(e) => {
            super::log::append(dirs, name, &format!("exec {name}:{action_id} failed: {e}"));
            eprintln!("tmuxy plugin {name}: {e}");
            // The token may be gone with whatever failed: a waiter that gets
            // no status stops when the pane closes.
            (1, true, Some(e.to_string()))
        }
    };
    if waited {
        if let Err(e) =
            crate::private_files::write(&status_path(dirs, token_id), status.to_string())
        {
            let message = format!("exec {name}:{action_id}: the exit status was not saved: {e}");
            super::log::append(dirs, name, &message);
            eprintln!("tmuxy plugin {name}: {message}");
        }
    }
    let in_a_pane = std::io::IsTerminal::is_terminal(&std::io::stdin());
    if let (false, Some(problem), Ok(pane)) = (in_a_pane, &problem, &target) {
        notify_failure(dirs, pane, name, problem);
    }
    if status != 0 && in_a_pane {
        eprintln!("\n[{name}:{action_id} exited with status {status}; press Enter to close]");
        let mut line = String::new();
        let _ = std::io::stdin().read_line(&mut line);
    }
    status
}

/// How an action's command ended.
struct Ran {
    status: i32,
    /// Someone waits for the status.
    waited: bool,
    /// Why it failed, for a command with no pane to say it in.
    problem: Option<String>,
}

fn exec_inner(dirs: &Layout, name: &str, action_id: &str, token_id: &str) -> Result<Ran> {
    let token = Token::take(dirs, token_id)?;
    if token.plugin != name || token.action != action_id {
        return Err(PluginError::Invalid(
            "the invocation token is for another action".into(),
        ));
    }
    let registry = Registry::load(dirs)?;
    let (plugin, action) = registry.action(name, action_id)?;

    let selection_file = match &token.selection {
        Some(text) => {
            let path = selection_path(dirs, token_id);
            crate::private_files::write(&path, text.as_bytes())
                .map_err(|e| PluginError::io(format!("writing {}", path.display()), e))?;
            Some(path)
        }
        None => None,
    };
    let context = context_json(
        dirs,
        plugin,
        Context {
            action: Some(action_id),
            trigger: token.trigger,
            pane: &token.pane,
            info: token.info.as_ref(),
            selection_file: selection_file.as_deref(),
            link: token.link.as_ref(),
        },
    )?;
    let mut cmd = command_for(plugin, action, &token.args)?;
    cmd.envs(plugin_env(dirs, plugin, &token.pane, context)?);
    if let Some(file) = &selection_file {
        cmd.env("TMUXY_SELECTION_FILE", file);
    }
    super::log::append(
        dirs,
        name,
        &format!("start {name}:{action_id} in {}", token.pane),
    );
    let stderr = (action.surface == Surface::None).then(|| stderr_path(dirs, token_id));
    if let Some(path) = &stderr {
        // No pane of its own: `tmuxy` in it acts from the target pane.
        cmd.env("TMUX_PANE", &token.pane);
        let file = crate::private_files::create(path)
            .map_err(|e| PluginError::io(format!("writing {}", path.display()), e))?;
        cmd.stderr(file);
    }
    let result = run_waiting(&mut cmd);
    if action.surface == Surface::None {
        announce_options(dirs);
    }
    let said = stderr.map(|path| {
        let last = last_line(&path);
        let _ = std::fs::remove_file(&path);
        last
    });
    if let Some(file) = &selection_file {
        let _ = std::fs::remove_file(file);
    }
    let code =
        result.map_err(|e| PluginError::io(format!("running {:?}", action.command[0]), e))?;
    let said = said.filter(|_| code != 0);
    let why = said.as_deref().filter(|l| !l.is_empty());
    let why = why.map(|l| format!(": {l}")).unwrap_or_default();
    super::log::append(
        dirs,
        name,
        &format!("exit {name}:{action_id} status {code}{why}"),
    );
    Ok(Ran {
        status: code,
        waited: token.wait,
        problem: said.map(|_| format!("{action_id} exited with status {code}{why}")),
    })
}

/// The last line with text in it near the end of a file, cut to a status
/// line's length.
pub(super) fn last_line(path: &Path) -> String {
    use std::io::{Read, Seek, SeekFrom};
    const TAIL: u64 = 4096;
    let mut tail = Vec::new();
    if let Ok(mut file) = std::fs::File::open(path) {
        let len = file.metadata().map_or(0, |m| m.len());
        let _ = file.seek(SeekFrom::Start(len.saturating_sub(TAIL)));
        let _ = file.take(TAIL).read_to_end(&mut tail);
    }
    let text = String::from_utf8_lossy(&tail);
    let line = text.lines().rev().map(str::trim).find(|l| !l.is_empty());
    let cut: String = line.unwrap_or_default().chars().take(200).collect();
    // It is shown inside tmuxy's own words, in the app and on a terminal.
    crate::plugins::manifest::escape_hostile(&cut)
}

/// Spawn and wait, with this process ignoring the interrupt and quit keys
/// meanwhile: they reach the whole foreground group, and the child decides
/// what they mean. The exit is still logged after a Ctrl-C.
///
/// The disposition is process-wide, which is why this runs only in the
/// short-lived `tmuxy plugin exec` process a pane runs ([`exec`]), never in
/// a server. The child is spawned first, so it starts with the default
/// dispositions rather than inheriting the ignore.
fn run_waiting(cmd: &mut std::process::Command) -> std::io::Result<i32> {
    let mut child = cmd.spawn()?;
    // SAFETY: `signal` with `SIG_IGN` installs no handler code, so nothing
    // runs in signal context; both signal numbers are valid, so neither call
    // returns `SIG_ERR`.
    #[cfg(unix)]
    let previous = unsafe {
        (
            libc::signal(libc::SIGINT, libc::SIG_IGN),
            libc::signal(libc::SIGQUIT, libc::SIG_IGN),
        )
    };
    let status = child.wait();
    // SAFETY: puts back exactly the dispositions the calls above replaced
    // (the default, or an ignore this process was started with), so nothing
    // is installed that was not there before the wait.
    #[cfg(unix)]
    unsafe {
        libc::signal(libc::SIGINT, previous.0);
        libc::signal(libc::SIGQUIT, previous.1);
    }
    let status = status?;
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(signal) = status.signal() {
            return Ok(128 + signal);
        }
    }
    Ok(status.code().unwrap_or(1))
}

/// The command a plugin's sidebar panel runs in its pane: `argv` in `cwd`
/// with `env`, as `ui::panel_start` resolved them. `tmuxy ui panel-run`
/// `exec`s it.
pub fn panel_command(
    argv: &[String],
    cwd: &Path,
    env: &[(String, String)],
) -> std::process::Command {
    let mut cmd = crate::process::command(&argv[0]);
    cmd.args(&argv[1..])
        .current_dir(cwd)
        .envs(env.iter().cloned());
    cmd
}

/// The command a `[[cli]]` verb runs, with the plugin's environment, in the
/// caller's working directory (the verb is the user's own command, run from
/// their shell). The CLI `exec`s it.
pub fn cli_command(dirs: &Layout, verb: &str, args: &[String]) -> Result<std::process::Command> {
    let registry = Registry::load(dirs)?;
    let (plugin, cli) = registry
        .verb(verb)
        .ok_or_else(|| PluginError::NotFound(format!("no plugin has the verb {verb:?}")))?;
    let program = resolve_command(&plugin.root, &cli.command)?;
    let pane = crate::run_shell::caller_pane_from_var("TMUXY_CALLER_PANE").unwrap_or_default();
    let context = context_json(
        dirs,
        plugin,
        Context {
            action: None,
            trigger: Trigger::Cli,
            pane: &pane,
            info: None,
            selection_file: None,
            link: None,
        },
    )?;
    let mut cmd = crate::process::command(program);
    cmd.args(&cli.command[1..])
        .args(args)
        .envs(plugin_env(dirs, plugin, &pane, context)?);
    super::log::append(dirs, &plugin.name, &format!("cli {verb}"));
    Ok(cmd)
}
