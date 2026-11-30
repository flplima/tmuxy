//! `[[guards]]`: a command that may object before a pane or a tab closes
//! (`plugins::guards` runs them).

use std::collections::HashSet;

use serde::Deserialize;
use toml::Spanned;

use super::super::is_valid_name;
use super::command_problem;
use super::report::Report;

/// What a guard runs before.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GuardEvent {
    /// One pane closing (`tmuxy pane kill`, MCP `pane_kill`).
    PaneClose,
    /// A tab closing, with every pane in it (`tmuxy tab kill`).
    TabClose,
}

impl GuardEvent {
    pub const ALL: [GuardEvent; 2] = [GuardEvent::PaneClose, GuardEvent::TabClose];

    pub fn as_str(self) -> &'static str {
        match self {
            GuardEvent::PaneClose => "pane.close",
            GuardEvent::TabClose => "tab.close",
        }
    }

    pub fn parse(text: &str) -> Option<GuardEvent> {
        Self::ALL.into_iter().find(|e| e.as_str() == text)
    }
}

/// A `[[guards]]` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guard {
    pub id: String,
    pub on: GuardEvent,
    /// argv, `command[0]` relative to the plugin's root, as an action's.
    pub command: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct RawGuard {
    id: Spanned<String>,
    on: Spanned<String>,
    command: Spanned<Vec<String>>,
}

pub(super) fn guards(raw: Vec<Spanned<RawGuard>>, report: &mut Report<'_>) -> Vec<Guard> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raw {
        let g = raw.into_inner();
        let id = g.id.get_ref().clone();
        if !is_valid_name(&id) {
            report.at(
                g.id.span(),
                format!("guard id {id:?}: use lowercase letters, digits and '-' (at most 40)"),
            );
        } else if !seen.insert(id.clone()) {
            report.at(g.id.span(), format!("guard id {id:?} is declared twice"));
        }
        let on = GuardEvent::parse(g.on.get_ref()).unwrap_or_else(|| {
            report.at(
                g.on.span(),
                format!("on {:?}: \"pane.close\" or \"tab.close\"", g.on.get_ref()),
            );
            GuardEvent::PaneClose
        });
        if let Some(problem) = command_problem(g.command.get_ref()) {
            report.at(g.command.span(), problem);
        }
        out.push(Guard {
            id,
            on,
            command: g.command.into_inner(),
        });
    }
    out
}
