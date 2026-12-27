//! Running `[[guards]]`: every installed plugin's say before a pane or a tab
//! closes (docs/PLUGINS.md).
//!
//! A guard is a command like an action's (inside its plugin, never a shell,
//! the plugin's environment), run without a pane: its stdout is read, its
//! stdin is null. Exit 0 lets the close go on; exit 1 objects, with its
//! stdout as the reason. Anything else (another status, a command that does
//! not start, one that outlives the timeout) objects too: a guard that could
//! not check is no yes. Every guard runs at once, so N guards cost one
//! timeout, not N.

use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::Serialize;

use super::invoke::{context_value, plugin_command, plugin_env, Context, PaneInfo, Trigger};
use super::manifest::{Guard, GuardEvent};
use super::registry::{Installed, Registry};
use super::{PluginError, Result};
use crate::paths::Layout;

/// How long a guard may take before it is killed and counted as an objection.
pub const GUARD_TIMEOUT: Duration = Duration::from_secs(3);

/// An objection's reason is cut to this many characters and lines.
const MAX_MESSAGE_CHARS: usize = 300;
const MAX_MESSAGE_LINES: usize = 3;

/// The most of a guard's stdout read; the rest is drained unread.
const MAX_STDOUT_BYTES: u64 = 16 * 1024;

/// A pane the close would end.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ClosingPane {
    pub id: String,
    pub cwd: String,
    pub command: String,
}

/// What is about to close.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Closing {
    pub event: GuardEvent,
    /// The pane closing, or the tab's active pane (`TMUXY_TARGET_PANE`).
    pub pane: String,
    /// The tab it is in (`TMUXY_TARGET_TAB` for `tab.close`).
    pub tab: String,
    pub session: String,
    /// Every pane the close ends: the one, or the whole tab's.
    pub panes: Vec<ClosingPane>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Objection {
    pub plugin: String,
    pub guard: String,
    pub message: String,
}

impl Objection {
    /// One line, as the CLI and MCP name it.
    pub fn describe(&self) -> String {
        let message = self.message.replace('\n', "; ");
        format!("{message} [{}:{}]", self.plugin, self.guard)
    }
}

/// The tmux format [`parse_panes`] reads, one pane per line.
pub const PANES_FORMAT: &str = "#{pane_id}\t#{window_id}\t#{session_name}\t#{pane_active}\t#{pane_current_command}\t#{pane_current_path}";

/// [`Closing`] from `list-panes -F` [`PANES_FORMAT`] over the target's
/// window: for `pane.close` the target pane alone, for `tab.close` every
/// row. `None` when the target is not among them.
pub fn parse_panes(event: GuardEvent, target: &str, rows: &str) -> Option<Closing> {
    let mut closing: Option<Closing> = None;
    for row in rows.lines() {
        let f: Vec<&str> = row.splitn(6, '\t').collect();
        let [id, tab, session, active, command, cwd] = f[..] else {
            continue;
        };
        let keep = match event {
            GuardEvent::PaneClose => id == target,
            GuardEvent::TabClose => true,
        };
        if !keep {
            continue;
        }
        let c = closing.get_or_insert_with(|| Closing {
            event,
            pane: id.to_string(),
            tab: tab.to_string(),
            session: session.to_string(),
            panes: Vec::new(),
        });
        if active == "1" {
            c.pane = id.to_string();
        }
        c.panes.push(ClosingPane {
            id: id.to_string(),
            cwd: cwd.to_string(),
            command: command.to_string(),
        });
    }
    closing
}

/// Read what `target` (a pane id for `pane.close`; a tab or a pane in it for
/// `tab.close`) would end, with a plain `list-panes` read: what a CLI verb
/// may run with control mode attached.
pub fn describe(event: GuardEvent, target: &str) -> Result<Closing> {
    let rows =
        crate::session::tmux_output(&list_panes(target)).map_err(|e| {
            match PluginError::from(e) {
                no_server @ PluginError::NoServer(_) => no_server,
                _ => PluginError::NotFound(format!("no pane or tab {target}")),
            }
        })?;
    parse_panes(event, target, &rows)
        .ok_or_else(|| PluginError::NotFound(format!("no pane or tab {target}")))
}

/// The `list-panes` whose rows [`parse_panes`] reads, as argv.
pub fn list_panes(target: &str) -> Vec<String> {
    ["list-panes", "-t", target, "-F", PANES_FORMAT]
        .map(String::from)
        .to_vec()
}

/// The objections to closing `target`, from the `list-panes` rows
/// [`list_panes`] read: a target no longer among them closes nothing, and
/// nothing objects to that.
pub fn objections_to(
    dirs: &Layout,
    event: GuardEvent,
    target: &str,
    rows: &str,
    timeout: Duration,
) -> Vec<Objection> {
    parse_panes(event, target, rows)
        .map_or_else(Vec::new, |closing| run_guards(dirs, &closing, timeout))
}

/// Whether any installed plugin has a guard for `event`, so a close with
/// none skips reading what it would end. A registry that does not load
/// counts as yes: [`run_guards`] then reports it as an objection.
pub fn installed_for(dirs: &Layout, event: GuardEvent) -> bool {
    Registry::load(dirs).map_or(true, |registry| {
        registry
            .plugins
            .iter()
            .filter(|p| p.manifest.runs_here())
            .any(|p| p.manifest.guards.iter().any(|g| g.on == event))
    })
}

/// Run every guard installed for `closing.event`, at once, and return their
/// objections; none means the close may go on.
pub fn run_guards(dirs: &Layout, closing: &Closing, timeout: Duration) -> Vec<Objection> {
    let registry = match Registry::load(dirs) {
        Ok(registry) => registry,
        Err(e) => {
            return vec![Objection {
                plugin: "plugins".into(),
                guard: String::new(),
                message: format!("plugins: could not check ({e})"),
            }]
        }
    };
    let guards: Vec<(&Installed, &Guard)> = registry
        .plugins
        .iter()
        .filter(|p| p.manifest.runs_here())
        .flat_map(|p| p.manifest.guards.iter().map(move |g| (p, g)))
        .filter(|(_, g)| g.on == closing.event)
        .collect();
    let deadline = Instant::now() + timeout;
    std::thread::scope(|scope| {
        let running: Vec<_> = guards
            .iter()
            .map(|(plugin, guard)| {
                let handle =
                    scope.spawn(move || run_one(dirs, plugin, guard, closing, deadline, timeout));
                (plugin, guard, handle)
            })
            .collect();
        // A guard whose thread panicked could not check: that is no yes.
        running
            .into_iter()
            .filter_map(|(plugin, guard, handle)| {
                handle.join().unwrap_or_else(|_| {
                    Some(Objection {
                        plugin: plugin.name.clone(),
                        guard: guard.id.clone(),
                        message: format!("{}: could not check (it crashed)", plugin.name),
                    })
                })
            })
            .collect()
    })
}

/// How one guard ended.
enum Verdict {
    Yes,
    No(String),
    Unknown(String),
}

fn run_one(
    dirs: &Layout,
    plugin: &Installed,
    guard: &Guard,
    closing: &Closing,
    deadline: Instant,
    timeout: Duration,
) -> Option<Objection> {
    let verdict = verdict(dirs, plugin, guard, closing, deadline, timeout);
    let (outcome, message) = match verdict {
        Verdict::Yes => ("no objection".to_string(), None),
        Verdict::No(text) => {
            let message = if text.is_empty() {
                format!("{} objects", plugin.name)
            } else {
                text
            };
            ("objects".to_string(), Some(message))
        }
        Verdict::Unknown(reason) => (
            format!("could not check: {reason}"),
            Some(format!("{}: could not check ({reason})", plugin.name)),
        ),
    };
    super::log::append(
        dirs,
        &plugin.name,
        &format!(
            "guard {}:{} on {} of {}: {outcome}",
            plugin.name,
            guard.id,
            closing.event.as_str(),
            closing.pane
        ),
    );
    message.map(|message| Objection {
        plugin: plugin.name.clone(),
        guard: guard.id.clone(),
        message,
    })
}

fn verdict(
    dirs: &Layout,
    plugin: &Installed,
    guard: &Guard,
    closing: &Closing,
    deadline: Instant,
    timeout: Duration,
) -> Verdict {
    let mut cmd = match command(dirs, plugin, guard, closing) {
        Ok(cmd) => cmd,
        Err(e) => return Verdict::Unknown(e.to_string()),
    };
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => return Verdict::Unknown(format!("{:?} did not start: {e}", guard.command[0])),
    };
    // Read on a thread of its own, so a full pipe never stalls the guard,
    // and a grandchild holding the pipe open never stalls the caller.
    let (sent, received) = mpsc::channel();
    if let Some(mut stdout) = child.stdout.take() {
        std::thread::spawn(move || {
            let mut kept = Vec::new();
            let _ = (&mut stdout).take(MAX_STDOUT_BYTES).read_to_end(&mut kept);
            let _ = sent.send(kept);
            let _ = std::io::copy(&mut stdout, &mut std::io::sink());
        });
    }
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(10));
            }
            Ok(None) => {
                kill_group(&mut child);
                return Verdict::Unknown(format!("timed out after {}s", timeout.as_secs_f32()));
            }
            Err(e) => {
                kill_group(&mut child);
                return Verdict::Unknown(e.to_string());
            }
        }
    };
    match status.code() {
        Some(0) => Verdict::Yes,
        Some(1) => {
            let wait = deadline
                .saturating_duration_since(Instant::now())
                .max(Duration::from_millis(100));
            let out = received.recv_timeout(wait).unwrap_or_default();
            Verdict::No(message(&String::from_utf8_lossy(&out)))
        }
        Some(code) => Verdict::Unknown(format!("exited with status {code}")),
        None => Verdict::Unknown("killed by a signal".into()),
    }
}

fn command(
    dirs: &Layout,
    plugin: &Installed,
    guard: &Guard,
    closing: &Closing,
) -> super::Result<Command> {
    let target = closing.panes.iter().find(|p| p.id == closing.pane);
    let info = PaneInfo {
        cwd: target.map(|p| p.cwd.clone()).unwrap_or_default(),
        command: target.map(|p| p.command.clone()).unwrap_or_default(),
        tab: closing.tab.clone(),
        session: closing.session.clone(),
    };
    let mut context = context_value(
        dirs,
        plugin,
        Context {
            action: None,
            trigger: Trigger::Guard,
            pane: &closing.pane,
            info: Some(&info),
            selection_file: None,
            link: None,
        },
    )?;
    context["guard"] = guard.id.clone().into();
    context["event"] = closing.event.as_str().into();
    context["panes"] = serde_json::to_value(&closing.panes).unwrap_or_default();
    let mut cmd = plugin_command(plugin, &guard.command)?;
    cmd.envs(plugin_env(
        dirs,
        plugin,
        &closing.pane,
        context.to_string(),
    )?)
    .env("TMUXY_GUARD_EVENT", closing.event.as_str())
    // A guard runs in no pane, so no `TMUX` says which server it guards.
    .env("TMUX_SOCKET", crate::session::tmux_socket())
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::null());
    if closing.event == GuardEvent::TabClose {
        cmd.env("TMUXY_TARGET_TAB", &closing.tab);
    }
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    Ok(cmd)
}

/// Kill a guard and whatever it started (its own process group), and reap it.
pub(super) fn kill_group(child: &mut std::process::Child) {
    #[cfg(unix)]
    if let Ok(pid) = i32::try_from(child.id()) {
        // SAFETY: kill(2) on the group this child leads (`process_group(0)`
        // made its pid the group id); it touches no memory.
        unsafe {
            libc::kill(-pid, libc::SIGKILL);
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// A guard's stdout as a reason: trimmed, control characters out, at most
/// [`MAX_MESSAGE_LINES`] lines and [`MAX_MESSAGE_CHARS`] characters.
pub fn message(out: &str) -> String {
    let lines: Vec<String> = out
        .trim()
        .lines()
        .map(|line| {
            line.chars()
                .map(|c| if c.is_control() { ' ' } else { c })
                .collect::<String>()
                .trim_end()
                .to_string()
        })
        .filter(|line| !line.is_empty())
        .collect();
    let mut text = lines
        .iter()
        .take(MAX_MESSAGE_LINES)
        .cloned()
        .collect::<Vec<_>>()
        .join("\n");
    let cut = text.chars().count() > MAX_MESSAGE_CHARS;
    if cut {
        text = text.chars().take(MAX_MESSAGE_CHARS - 1).collect();
    }
    if cut || lines.len() > MAX_MESSAGE_LINES {
        text.push('…');
    }
    text
}
