//! Opening an action's surface: the one tmux command list per surface, run
//! through `tmux run-shell` (`run_shell`).

use std::path::{Path, PathBuf};

use super::super::manifest::{Dim, Size, Surface};
use super::super::registry::{resolve_command, Registry};
use super::super::{PluginError, Result};
use super::token::{is_pane_id, status_path, token_path, PaneInfo, Token, Trigger};
use crate::float::{free_index, Backdrop, Float};
use crate::paths::Layout;

#[derive(Debug, Clone)]
pub struct OpenRequest {
    pub plugin: String,
    pub action: String,
    pub pane: String,
    pub trigger: Trigger,
    /// A token [`prepare`] already wrote; `None` makes one.
    pub token: Option<String>,
    pub args: Vec<String>,
    /// `--wait`: the command leaves its exit status for [`wait`].
    pub wait: bool,
}

#[derive(Debug, Clone)]
pub struct Opened {
    pub token: String,
    /// The pane the command runs in.
    pub pane: Option<String>,
    pub surface: Surface,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub pane: String,
    pub window: String,
    pub session_id: String,
    pub window_width: u32,
    pub window_height: u32,
    /// The lowest window index free in the session, for a float.
    pub free_index: u32,
}

const DEFAULT_FLOAT: Size = Size {
    width: Some(Dim::Percent(80)),
    height: Some(Dim::Percent(70)),
};

/// The one tmux command list (`;` as its own argument) that opens `surface`
/// on `target`, running `run` in `root`, and prints the new pane's id. A
/// float or popup is [`crate::float::Float`]'s list.
///
/// `split-window` without `-d` makes the new pane the current one for the
/// commands after it in the same list, so the untargeted `resize-pane -Z`
/// and `break-pane` act on it.
pub fn surface_argv(
    surface: Surface,
    size: Option<Size>,
    target: &Target,
    root: &Path,
    run: &str,
    name: &str,
) -> Vec<String> {
    if matches!(surface, Surface::Float | Surface::Popup) {
        let size = size.unwrap_or(DEFAULT_FLOAT);
        let fit = |dim: Option<Dim>, default: Option<Dim>, cells: u32| {
            dim.or(default)
                .map(|d| d.resolve(cells))
                .unwrap_or(1)
                .min(cells.max(1))
        };
        let popup = surface == Surface::Popup;
        return Float {
            from_pane: Some(target.pane.clone()),
            cwd: Some(crate::TmuxLiteral::new(&root.display().to_string()).for_format()),
            command: Some(run.to_string()),
            at: format!("{}:{}", target.session_id, target.free_index),
            parent_window: Some(target.window.clone()),
            width: Some(fit(size.width, DEFAULT_FLOAT.width, target.window_width)),
            height: Some(fit(size.height, DEFAULT_FLOAT.height, target.window_height)),
            drawer: None,
            backdrop: popup.then_some(Backdrop::Dim),
            no_header: popup,
        }
        .argv();
    }
    let mut argv: Vec<String> = vec!["split-window".into()];
    if surface == Surface::Split {
        argv.push("-h".into());
    }
    argv.extend([
        "-t".into(),
        target.pane.clone(),
        "-c".into(),
        crate::TmuxLiteral::new(&root.display().to_string()).for_format_argv(),
        "-P".into(),
        "-F".into(),
        "#{pane_id}".into(),
        crate::TmuxLiteral::new(run).for_argv(),
    ]);
    match surface {
        Surface::Zoomed => argv.extend([";", "resize-pane", "-Z"].map(String::from)),
        Surface::Tab => argv.extend(
            [
                ";",
                "break-pane",
                "-n",
                &crate::TmuxLiteral::new(name).for_argv(),
            ]
            .map(String::from),
        ),
        _ => {}
    }
    argv
}

/// The tmux command that runs `run` with no pane. Its output and its status
/// are kept from tmux, which would show either in a view mode over the
/// user's pane: [`exec`](super::exec) reports a failure. `wait` returns when
/// the command does.
pub fn job_argv(run: &str, wait: bool) -> Vec<String> {
    let mut argv = vec!["run-shell".to_string()];
    if !wait {
        argv.push("-b".into());
    }
    argv.push(format!("({run}) </dev/null >/dev/null 2>&1 || :"));
    argv
}

/// The new pane's command: this build's binary running `plugin exec`, as a
/// shell line. Only the binary's path is free text, and a path with `#` is
/// refused rather than escaped: tmux format-expands what it hands the shell,
/// and the escape is not the same on every version.
pub fn exec_command_line(
    exe: &Path,
    subcommand: Option<&str>,
    name: &str,
    action: &str,
    token: &str,
) -> Result<String> {
    let exe = exe.display().to_string();
    if exe.contains('#') {
        return Err(PluginError::Invalid(format!(
            "tmuxy's binary path {exe:?} contains '#', which tmux would expand"
        )));
    }
    let mut argv = vec![exe.as_str()];
    argv.extend(subcommand);
    argv.extend(["plugin", "exec", name, action, token]);
    Ok(format!("exec {}", crate::argv::shell_line(&argv)))
}

/// This build's binary and the subcommand its server verbs sit under.
fn own_command() -> Result<(PathBuf, Option<&'static str>)> {
    if let Some(cmd) = crate::session::server_command() {
        return Ok(cmd);
    }
    std::env::current_exe()
        .map(|exe| (exe, None))
        .map_err(|e| PluginError::io("finding tmuxy's own binary", e))
}

fn tmux(argv: &[String]) -> Result<String> {
    crate::session::tmux_output(argv).map_err(PluginError::from)
}

fn describe_pane(pane: &str) -> Result<(Target, PaneInfo)> {
    let out = tmux(&[
        "display-message".into(),
        "-p".into(),
        "-t".into(),
        pane.into(),
        "#{pane_id}\t#{window_id}\t#{session_id}\t#{window_width}\t#{window_height}\t#{session_name}\t#{pane_current_command}\t#{pane_current_path}".into(),
    ])
    .map_err(|e| match e {
        PluginError::NoServer(_) => e,
        _ => PluginError::NotFound(format!("no pane {pane}")),
    })?;
    let line = out.lines().next().unwrap_or_default();
    // The pane's own answer only: tmux answers a closed pane's read for its
    // default pane, or for none.
    let f: Vec<&str> = match line.split_once('\t') {
        Some((id, rest)) if id == pane => rest.splitn(7, '\t').collect(),
        _ => Vec::new(),
    };
    if f.len() < 7 || !f[0].starts_with('@') {
        return Err(PluginError::NotFound(format!("no pane {pane}")));
    }
    let indices = tmux(&[
        "list-windows".into(),
        "-t".into(),
        f[1].into(),
        "-F".into(),
        "#{window_index}".into(),
    ])
    .unwrap_or_default();
    let target = Target {
        pane: pane.to_string(),
        window: f[0].to_string(),
        session_id: f[1].to_string(),
        window_width: f[2].parse().unwrap_or(80),
        window_height: f[3].parse().unwrap_or(24),
        free_index: free_index(&indices),
    };
    let info = PaneInfo {
        tab: f[0].to_string(),
        session: f[4].to_string(),
        command: f[5].to_string(),
        cwd: f[6].to_string(),
    };
    Ok((target, info))
}

/// Open an action's surface. The reads run as they are; the command list
/// that creates the pane runs inside `tmux run-shell` (`run_shell`), so this is
/// safe to call from a plain process with control mode attached.
pub fn open(dirs: &Layout, request: &OpenRequest) -> Result<Opened> {
    if !is_pane_id(&request.pane) {
        return Err(PluginError::Invalid(format!(
            "{:?} is not a pane id",
            request.pane
        )));
    }
    let registry = Registry::load(dirs)?;
    let (plugin, action) = registry.action(&request.plugin, &request.action)?;
    resolve_command(&plugin.root, &action.command)?;
    if let Some(problem) = super::super::root_path_problem(&plugin.root) {
        return Err(PluginError::Invalid(problem));
    }

    let (target, info) = describe_pane(&request.pane)?;
    let (mut token, id) = match &request.token {
        Some(id) => {
            let token = Token::read(dirs, id)?;
            if token.plugin != request.plugin || token.action != request.action {
                return Err(PluginError::Invalid(
                    "the invocation token is for another action".into(),
                ));
            }
            (token, id.clone())
        }
        None => {
            let mut token = Token::new(
                &request.plugin,
                &request.action,
                request.trigger,
                &request.pane,
            );
            token.args = request.args.clone();
            let id = token.create(dirs)?;
            (token, id)
        }
    };
    token.pane = request.pane.clone();
    token.wait = request.wait;
    token.info = Some(info);
    token.write(dirs, &id)?;

    let (exe, sub) = own_command()?;
    let run = exec_command_line(&exe, sub, &plugin.name, &action.id, &id)?;
    let argv = match action.surface {
        Surface::None => job_argv(&run, request.wait),
        surface => surface_argv(
            surface,
            action.size,
            &target,
            &plugin.root,
            &run,
            &plugin.name,
        ),
    };
    let out = match crate::run_shell::tmux(dirs, &argv) {
        Ok(out) => out,
        Err(e) => {
            let _ = std::fs::remove_file(token_path(dirs, &id));
            return Err(e.into());
        }
    };
    let pane = out
        .lines()
        .map(str::trim)
        .find(|l| is_pane_id(l))
        .map(str::to_string);
    if request.wait && pane.is_none() && action.surface != Surface::None {
        return Err(PluginError::Invalid(
            "tmux did not say which pane it opened, so there is nothing to wait for".into(),
        ));
    }
    super::super::log::append(
        dirs,
        &plugin.name,
        &format!(
            "open {}:{} ({}) as {} on {} -> {}",
            plugin.name,
            action.id,
            request.trigger.as_str(),
            action.surface.as_str(),
            request.pane,
            pane.as_deref().unwrap_or("no pane"),
        ),
    );
    Ok(Opened {
        token: id,
        pane,
        surface: action.surface,
    })
}

/// Say on the target pane's status line that a menu launch failed, and where
/// to look.
pub fn notify_failure(dirs: &Layout, pane: &str, plugin: &str, error: &str) {
    if !is_pane_id(pane) {
        return;
    }
    let text: String = format!("plugin {plugin}: {error} (tmuxy plugin log {plugin})")
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>();
    crate::notice::show(dirs, pane, &text);
}

/// Tell every attached tmuxy that a plugin's command may have written a tab's
/// options, `@tmuxy-layout` or a state of its own: tmux reports those at most
/// once a second, and the key would seem slow for as long. Only control
/// clients are told; a plain terminal would print the message. Before tmux
/// 3.4 they get none (`TmuxCaps::sends_messages`), and the report shows it.
pub fn announce_options(dirs: &Layout) {
    let clients = tmux(&[
        "list-clients".into(),
        "-F".into(),
        "#{client_control_mode} #{client_name}".into(),
    ]);
    let argv = announcement(&clients.unwrap_or_default());
    if !argv.is_empty() {
        let _ = crate::run_shell::tmux(dirs, &argv);
    }
}

/// The command list that messages each control client of a `list-clients`
/// answer; empty when there is none.
pub fn announcement(clients: &str) -> Vec<String> {
    let mut argv: Vec<String> = Vec::new();
    for client in clients.lines().filter_map(|l| l.strip_prefix("1 ")) {
        if !argv.is_empty() {
            argv.push(";".into());
        }
        argv.extend(
            [
                "display-message",
                "-c",
                client,
                crate::tmux_compat::RELIST_TAG,
            ]
            .map(String::from),
        );
    }
    argv
}

/// Wait for the command a token launched to exit, and return its status
/// (`tmuxy plugin action --wait`). A pane that closed or whose process
/// died without writing one (killed before its command started, a status
/// file that could not be written) is a failure, status 1. A command with no
/// pane has ended by the time [`open`] returns.
pub fn wait(dirs: &Layout, token_id: &str, pane: Option<&str>) -> i32 {
    let path = status_path(dirs, token_id);
    let read_status = || {
        let code = std::fs::read_to_string(&path).ok()?.trim().parse().ok()?;
        let _ = std::fs::remove_file(&path);
        Some(code)
    };
    let Some(pane) = pane else {
        return read_status().unwrap_or(1);
    };
    for tick in 0u64.. {
        if let Some(code) = read_status() {
            return code;
        }
        if tick % 20 == 19 {
            let answer = tmux(&[
                "display-message".into(),
                "-p".into(),
                "-t".into(),
                pane.into(),
                "#{pane_id} #{pane_dead}".into(),
            ]);
            if !pane_running(answer.as_deref().unwrap_or(""), pane) {
                return read_status().unwrap_or(1);
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    1
}

/// Whether `display-message -p '#{pane_id} #{pane_dead}'` says `pane` still
/// runs its process. A pane kept open after its process exited
/// (`remain-on-exit`) is dead: nothing in it will write a status.
pub fn pane_running(answer: &str, pane: &str) -> bool {
    answer.trim() == format!("{pane} 0")
}
