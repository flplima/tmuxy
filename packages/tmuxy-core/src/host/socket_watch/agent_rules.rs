//! A state for agents that have no hooks, read off their screens: Gemini
//! CLI, Aider, Cursor's agent, Amp, and the agents whose hooks are code
//! (OpenCode, Pi, Crush). Their panes would otherwise show nothing.
//!
//! The signs, from the bottom of the screen, every pass of the socket watch:
//!
//!   * an approval dialog ([`super::agent_screen::shows_dialog`]) is
//!     `needs-input`;
//!   * a screen that changed since the last pass is `working`: the agent is
//!     printing, or its spinner is turning;
//!   * a screen that has held still for [`STILL_PASSES`] passes is `idle`.
//!
//! The rules never take over a state something else declared. What they
//! last wrote is kept beside the state (`@tmuxy-rules-state`), and they
//! change the state only while it is still theirs or unset: a hook, a
//! `tmuxy pane state`, a program's own report or a send's question wins.
//! When the agent's process ends, a state that is still theirs is taken
//! off. Every write is conditional on the state the pass read, so one
//! declared between the read and the write is not overwritten either.
//!
//! An agent run by an interpreter (`node`, `python3`) is found by the
//! script it runs ([`program`]).
//!
//! The user's own rules (`~/.config/tmuxy/agents/<name>.toml`, [`user`])
//! name more agents and give states for text on screen; a matching one
//! comes ahead of the signs above.

pub mod explain;
pub mod program;
pub mod user;

pub use explain::Why;

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::time::Instant;

use super::PaneRow;
use crate::argv::run_shell_word;
use crate::constants::tmux_options;
use crate::PaneStateName;

/// The processes read by these rules. The agents with hooks
/// ([`super::agent_screen::AGENT_COMMANDS`]) are not among them: their
/// hooks own their state.
pub const RULE_AGENTS: [&str; 7] = [
    "gemini",
    "aider",
    "cursor-agent",
    "amp",
    "opencode",
    "pi",
    "crush",
];

/// Passes a screen must hold still for before the agent reads as idle:
/// about four and a half seconds at the socket watch's pace. Shorter, and a
/// pause between two tool calls reads as the end of the turn.
pub const STILL_PASSES: u32 = 3;

pub fn is_rule_agent(command: &str) -> bool {
    RULE_AGENTS.contains(&command)
}

/// What one pane's screen has been doing.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Track {
    hash: u64,
    still: u32,
}

fn hash(screen: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    screen.hash(&mut hasher);
    hasher.finish()
}

impl Track {
    /// A screen seen for the first time.
    pub fn new(screen: &str) -> Track {
        Track {
            hash: hash(screen),
            still: 0,
        }
    }

    /// The next read of the screen: how many reads in a row it has now held
    /// still for (0 when it changed).
    pub fn see(&mut self, screen: &str) -> u32 {
        let now = hash(screen);
        if self.hash == now {
            self.still = self.still.saturating_add(1);
        } else {
            self.hash = now;
            self.still = 0;
        }
        self.still
    }
}

/// The state the screen says, given what it was doing: `None` while it has
/// not settled into a sign yet (first sight, or still for too short a time).
pub fn judge(track: &mut Option<Track>, screen: &str) -> Option<(PaneStateName, Why)> {
    let dialog = super::agent_screen::shows_dialog(screen)
        .then_some((PaneStateName::NeedsInput, Why::Dialog));
    let Some(seen) = track else {
        // First sight: nothing to compare with yet.
        *track = Some(Track::new(screen));
        return dialog;
    };
    let still = seen.see(screen);
    if dialog.is_some() {
        return dialog;
    }
    match still {
        0 => Some((PaneStateName::Working, Why::Changed)),
        n if n >= STILL_PASSES => Some((PaneStateName::Idle, Why::Still)),
        _ => None,
    }
}

/// What the rules do to a pane: write a state, take theirs off, or nothing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    /// The state, and why ([`Why::token`]).
    Set(&'static str, String),
    Clear,
}

/// The change, given the pane's state now (`current`), what the rules last
/// wrote (`ours`), and what the screen says (`wanted`). A state that is not
/// the rules' own is left alone; so is a pane a send is asking on.
pub fn decide(
    current: &str,
    ours: &str,
    wanted: Option<(PaneStateName, Why)>,
    asking: bool,
) -> Option<Change> {
    let theirs = !current.is_empty() && current != ours;
    if theirs || asking {
        return None;
    }
    let (wanted, why) = wanted?;
    (wanted.as_str() != current).then(|| Change::Set(wanted.as_str(), why.token()))
}

/// The panes the rules read, and what each screen has been doing.
pub struct Rules {
    tracks: HashMap<String, Option<Track>>,
    /// Where the user's rule files are.
    dir: PathBuf,
    user: user::UserRules,
}

impl Default for Rules {
    fn default() -> Self {
        Self::with_dir(crate::paths::config_dir().join("agents"))
    }
}

fn tmux_output(args: &[&str]) -> Option<String> {
    let output = crate::session::tmux_command().args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

/// The state the rules last wrote on `pane`; empty for none.
fn ours(pane: &str) -> String {
    tmux_output(&[
        "show-options",
        "-pqv",
        "-t",
        pane,
        tmux_options::RULES_STATE,
    ])
    .unwrap_or_default()
    .trim()
    .to_string()
}

/// The tmux command that makes `change` on `pane` while its state still
/// reads `read`, as argv words: the state and the rules' own note of it
/// together, so a reader never sees one without the other, and nothing at
/// all when a writer declared another state since the pass read it.
///
/// `None` when `read` is not a state word or empty: it goes into the
/// condition as written.
pub fn guarded_command(pane: &str, read: &str, change: &Change) -> Option<Vec<String>> {
    if !read.is_empty() && PaneStateName::parse(read).is_none() {
        return None;
    }
    let commands = match change {
        Change::Set(state, why) => [
            (tmux_options::PANE_STATE, *state),
            (tmux_options::RULES_STATE, *state),
            (tmux_options::RULES_WHY, why.as_str()),
        ]
        .map(|(option, value)| format!("set-option -p -t {pane} {option} {value}"))
        .join(" ; "),
        Change::Clear => [
            tmux_options::PANE_STATE,
            tmux_options::RULES_STATE,
            tmux_options::RULES_WHY,
        ]
        .map(|option| format!("set-option -pu -t {pane} {option}"))
        .join(" ; "),
    };
    let still = format!("#{{==:#{{{}}},{read}}}", tmux_options::PANE_STATE);
    Some(
        ["if-shell", "-F", "-t", pane, &still, &commands]
            .map(String::from)
            .to_vec(),
    )
}

/// Write `change` on `pane` through `run-shell`, if its state still reads
/// `read`.
fn write(pane: &str, read: &str, change: &Change) {
    let Some(guarded) = guarded_command(pane, read, change) else {
        return;
    };
    let words: Vec<String> = crate::session::tmux_argv(false)
        .into_iter()
        .chain(guarded)
        .map(|w| run_shell_word(&w))
        .collect();
    let line = words.join(" ");
    if tmux_output(&["run-shell", "-b", &line]).is_none() {
        tracing::debug!(target: "tmuxy_core::agents", pane, "the screen's state was not written");
    }
}

impl Rules {
    /// Rules whose user files are in `dir`.
    pub fn with_dir(dir: PathBuf) -> Self {
        Rules {
            tracks: HashMap::new(),
            dir,
            user: user::UserRules::default(),
        }
    }

    /// The user's rules as last read, and what was wrong with the others.
    pub fn user(&self) -> &user::UserRules {
        &self.user
    }

    /// One pass over every pane on the socket.
    pub fn pass(&mut self, rows: &[PaneRow]) {
        self.user.refresh(&self.dir, Instant::now());
        let mut seen = HashMap::new();
        for row in rows {
            let tracked = self.tracks.remove(&row.pane_id);
            let program = program::program(row.pid, &row.command);
            if !is_rule_agent(&program) && !self.user.knows(&program) {
                // The agent is gone from this pane: a state that is still the
                // rules' own goes with it.
                if tracked.is_some() && !row.state.is_empty() && row.state == ours(&row.pane_id) {
                    write(&row.pane_id, &row.state, &Change::Clear);
                }
                continue;
            }
            let mut track = tracked.unwrap_or_default();
            let Some(screen) = tmux_output(&["capture-pane", "-p", "-t", &row.pane_id]) else {
                seen.insert(row.pane_id.clone(), track);
                continue;
            };
            let signs = judge(&mut track, &screen);
            let wanted = self
                .user
                .matching(&program, &screen)
                .map(|rule| (rule.state, rule.why.clone()))
                .or(signs);
            let mine = if row.state.is_empty() {
                String::new()
            } else {
                ours(&row.pane_id)
            };
            if let Some(change) = decide(&row.state, &mine, wanted, row.asking) {
                tracing::debug!(target: "tmuxy_core::agents", pane = %row.pane_id, ?change, "the screen sets the pane state");
                write(&row.pane_id, &row.state, &change);
            }
            seen.insert(row.pane_id.clone(), track);
        }
        self.tracks = seen;
    }
}

#[cfg(test)]
#[path = "agent_rules_tests.rs"]
mod tests;
