//! The screen's word on the pane of an agent whose own hooks declare its
//! state (`tmuxy pane state`, OSC 7501), for the moments they say nothing:
//! Antigravity has no hook for a permission prompt at all, and Claude Code
//! and Codex fire none when the user answers one — the next hook is the
//! tool finishing, which for a long command is minutes later. A pane whose
//! state the screen rules wrote is theirs ([`super::agent_rules`]).
//!
//! So the bottom of every agent pane with a declared state is read, and the
//! state corrected on two signs. An approval dialog: one on screen is
//! `needs-input`; one seen to go away again is `working`, the user having
//! answered it. And a Claude Code turn cancelled with Esc, which fires no
//! hook: a `working` Claude Code pane whose screen holds still is `idle`
//! ([`Corrector::settle`]). The hooks own every other change, and a write
//! lands only while the pane's state is still the one the pass read. It is
//! what the tmux tools for agents settled on (agent-deck, tmux-agent-deck,
//! bosun): hooks for the turn, the screen for what they miss.
//!
//! Reads are read-only tmux subprocesses (`capture-pane`), which tmux runs
//! safely beside an attached control-mode client; the one write goes
//! through `run-shell`, as the CLI's do (docs/TMUX.md).

use std::collections::HashSet;

use std::collections::HashMap;

use super::agent_rules::{Track, STILL_PASSES};
use super::PaneRow;
use crate::agent_dialog::is_claude;
use crate::agent_dialog::BOTTOM_LINES;
pub use crate::agent_dialog::{is_agent, shows_dialog, AGENT_COMMANDS};
use crate::argv::run_shell_word;
use crate::constants::tmux_options;
use crate::PaneStateName::{Idle, NeedsInput, Working};

/// The hint Claude Code prints under a running turn's spinner in the
/// versions that print one.
const RUNNING_HINT: &str = "esc to interrupt";

fn shows_hint(screen: &str) -> bool {
    let lines: Vec<&str> = screen.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(BOTTOM_LINES)..]
        .iter()
        .any(|l| l.contains(RUNNING_HINT))
}

/// The panes whose `needs-input` a dialog on screen backs: the ones the
/// screen may take it off again once the dialog is gone.
#[derive(Default)]
pub struct Corrector {
    dialogs: HashSet<String>,
    /// The `working` Claude Code panes' screens, for [`Corrector::settle`].
    screens: HashMap<String, Track>,
}

impl Corrector {
    /// `idle` for a Claude Code pane its hooks left `working` whose screen
    /// has held still for [`STILL_PASSES`] reads in a row: the turn was
    /// cancelled with Esc, which fires no hook. A running turn's spinner
    /// turns and its timer ticks every second, so its screen never holds
    /// still between two reads; a version that prints "esc to interrupt"
    /// holds the turn on that hint alone. Any other state, or a send's
    /// question, starts the count again.
    pub(super) fn settle(&mut self, row: &PaneRow, screen: &str) -> Option<&'static str> {
        let working = crate::PaneStateName::parse(&row.state) == Some(Working);
        let claude = is_claude(&row.command);
        if !working || !claude || row.asking || shows_hint(screen) {
            self.screens.remove(&row.pane_id);
            return None;
        }
        let Some(track) = self.screens.get_mut(&row.pane_id) else {
            self.screens.insert(row.pane_id.clone(), Track::new(screen));
            return None;
        };
        if track.see(screen) < STILL_PASSES {
            return None;
        }
        self.screens.remove(&row.pane_id);
        Some(Idle.as_str())
    }

    /// `None` leaves the state as it is.
    fn correct(&mut self, row: &PaneRow, dialog: bool) -> Option<&'static str> {
        if row.asking {
            self.dialogs.remove(&row.pane_id);
            return None;
        }
        match (crate::PaneStateName::parse(&row.state), dialog) {
            (Some(Working | Idle), true) => {
                self.dialogs.insert(row.pane_id.clone());
                Some(NeedsInput.as_str())
            }
            (Some(NeedsInput), true) => {
                self.dialogs.insert(row.pane_id.clone());
                None
            }
            (Some(NeedsInput), false) => self
                .dialogs
                .remove(&row.pane_id)
                .then_some(Working.as_str()),
            _ => {
                self.dialogs.remove(&row.pane_id);
                None
            }
        }
    }

    fn retain(&mut self, rows: &[PaneRow]) {
        let live = |pane: &String| rows.iter().any(|row| &row.pane_id == pane);
        self.dialogs.retain(|pane| live(pane));
        self.screens.retain(|pane, _| live(pane));
    }
}

/// The tmux command, as argv words, that sets `pane`'s state to `state`
/// while it still reads `read`: a hook that declared another state since
/// the pass read it wins.
fn guarded_set(pane: &str, read: &str, state: &str) -> [String; 6] {
    let still = format!("#{{==:#{{{}}},{read}}}", tmux_options::PANE_STATE);
    let set = format!(
        "set-option -p -t {pane} {} {state}",
        tmux_options::PANE_STATE
    );
    ["if-shell", "-F", "-t", pane, &still, &set].map(String::from)
}

fn tmux_output(args: &[&str]) -> Option<String> {
    let output = crate::session::tmux_command().args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

impl Corrector {
    /// Only an agent pane with a declared state is read.
    pub(super) fn pass(&mut self, rows: &[PaneRow]) {
        self.retain(rows);
        for row in rows
            .iter()
            .filter(|row| row.state_is_declared() && is_agent(&row.command))
        {
            let Some(screen) = tmux_output(&["capture-pane", "-p", "-t", &row.pane_id]) else {
                continue;
            };
            let corrected = self.correct(row, shows_dialog(&screen));
            let Some(state) = corrected.or_else(|| self.settle(row, &screen)) else {
                continue;
            };
            tracing::debug!(target: "tmuxy_core::agents", pane = %row.pane_id, state, "the screen corrects the pane state");
            let line = crate::session::tmux_argv(false)
                .into_iter()
                .chain(guarded_set(&row.pane_id, &row.state, state))
                .map(|w| run_shell_word(&w))
                .collect::<Vec<_>>()
                .join(" ");
            if tmux_output(&["run-shell", "-b", &line]).is_none() {
                tracing::debug!(target: "tmuxy_core::agents", pane = %row.pane_id, "the corrected state was not written");
            }
        }
    }
}

#[cfg(test)]
#[path = "agent_screen_tests.rs"]
mod tests;
