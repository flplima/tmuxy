//! A client's command on its way to tmux, and what comes back for it: a
//! caller's reply, a relayed `run-shell`'s output and exit status, or the
//! output and `%error` of a fire-and-forget command, shown to the person.

use super::*;
use crate::tmux_command::{self, CommandList, SEND_KEYS};

pub(super) enum Waiter<W> {
    Caller(W),
    /// A fire-and-forget command whose `%error` is shown, so the person
    /// learns why nothing happened.
    ReportFailure,
    /// A fire-and-forget `run-shell`, relayed through the server option it
    /// names (`run_shell`).
    RunShell(String),
    /// A caller's `run-shell`, relayed the same way: a non-zero exit is the
    /// reply's error.
    CallerRunShell(W, String),
    /// The batch of reads out on a paced link (`reads`).
    Reads,
    /// An arrangement's own move of a window's panes, held until it is in.
    PaneMoves,
}

/// Keystrokes (`send-keys`, pinned or not) are not marker-wrapped: they are
/// the hot path, one command per key, and the only way they fail is a
/// vanished pane, which the layout already shows.
pub(super) fn reports_failure(list: &CommandList) -> bool {
    !list.top_level().any(|command| command.runs(&SEND_KEYS))
}

/// [`reports_failure`] for a routed command line: what a host that sends
/// keystrokes without waiting on a reply (the browser guest) asks, so the rule
/// has one home.
pub fn command_reports_failure(command: &str) -> bool {
    reports_failure(&tmux_command::parse(command))
}

impl<W> MonitorCore<W> {
    /// A command a client sent — routed already (`command_router`) — as the
    /// lines that run it, with `waiter` (the caller, when one wants the
    /// output) registered for its reply. A `run-shell` goes through the relay
    /// that keeps tmux 3.4's view mode out of a pane tmuxy draws.
    ///
    /// A `select-window -t @N` is pinned to this client's session (X13):
    /// tmux takes a bare window id to the session that holds it and was
    /// active last, which in a session group is as often another window's
    /// member. The session is the one tmux last said this client is on, by
    /// id — the name a host attached with goes stale on a rename.
    pub fn command(&mut self, command: &str, waiter: Option<W>, now: Instant) -> Outgoing {
        let moved = self.rewrite_verbs(command);
        let command = moved.as_deref().unwrap_or(command);
        let pinned = self
            .aggregator
            .session_target()
            .and_then(|session| tmux_command::parse(command).pin_window_selects_to(&session));
        let command = pinned.as_deref().unwrap_or(command);
        let list = tmux_command::parse(command);
        for window_id in super::current_window::untagged_window_ids(&list) {
            self.aggregator.clear_window_type(&window_id);
        }
        let settles = crate::tmux_compat::settles(&list);
        if settles {
            self.aggregator.arm_settling(now);
            debug!("settling armed for a multi-step script");
        }
        let unannounced = crate::tmux_compat::relists_after(&list, self.aggregator.caps());
        let relists = self.aggregator.markers().relist_commands(unannounced);
        let relists = self.reads_out(relists, now);

        let id = self.fresh_reply_id();
        if moved.is_some() {
            self.aggregator.tag_shifts(id);
        }
        let key = run_shell::relay_key(id);
        let relayed = run_shell::relay_run_shell(command, &key, &self.shell_line);
        let (outgoing, waiter) = match (waiter, relayed) {
            (Some(w), Some(relayed)) => (relayed, Some(Waiter::CallerRunShell(w, key))),
            (Some(w), None) => (command.to_string(), Some(Waiter::Caller(w))),
            (None, Some(relayed)) => (relayed, Some(Waiter::RunShell(key))),
            (None, None) if reports_failure(&list) => {
                (command.to_string(), Some(Waiter::ReportFailure))
            }
            (None, None) => (command.to_string(), None),
        };
        let Some(waiter) = waiter else {
            // No reply comes back to release a window a verb reshaped.
            self.aggregator.release_shifts(id);
            // Typed text is one `send-keys` per line (a blank one would
            // detach this client), and the connection writes a line each.
            return Outgoing {
                lines: super::super::control_mode_lines(&outgoing)
                    .map(str::to_string)
                    .collect(),
                relists,
                reply_id: None,
                settles,
            };
        };
        self.wait_for_reply(id, waiter, now);
        Outgoing {
            lines: self.aggregator.markers().reply_wrapped_lines(id, &outgoing),
            relists,
            reply_id: Some(id),
            settles,
        }
    }

    /// A verb tmux does not have, one a layout arrangement answers to
    /// (`Arrangement::verbs`), as the commands that do it, worked out from
    /// the window's layout (`state/arrange_ops.rs`): one line, so tmux reports
    /// no layout until the panes have landed whole. None for any other
    /// command, and for a move this state cannot make, which tmux then
    /// refuses as an unknown command.
    fn rewrite_verbs(&mut self, command: &str) -> Option<String> {
        let rows = self.client_size.map(|(_, rows)| rows);
        let list = tmux_command::parse(command);
        let mut moved = false;
        let parts: Vec<String> = list
            .top_level()
            .map(
                |c| match self.aggregator.verb_commands(c.verb(), c.args(), rows) {
                    Some(commands) => {
                        moved = true;
                        commands.join(" ; ")
                    }
                    None => c.text.trim().to_string(),
                },
            )
            .collect();
        moved.then(|| parts.join(" ; "))
    }

    /// `outgoing` could not be written: its caller is told now rather than
    /// at the timeout, and a settling it armed is lifted.
    pub fn not_sent(&mut self, outgoing: &Outgoing, error: &str) -> Vec<Action<W>> {
        if outgoing.settles {
            self.aggregator.clear_settling();
        }
        let waiter = outgoing.reply_id.and_then(|id| {
            self.aggregator.release_shifts(id);
            self.replies.remove(&id)
        });
        let mut actions = Vec::new();
        if let Some((Waiter::Caller(w) | Waiter::CallerRunShell(w, _), _, _)) = waiter {
            actions.push(Action::Answer(w, CommandReply::failed(error)));
        }
        actions.push(Action::Notify(Notice::Error(format!(
            "Failed to run command: {error}"
        ))));
        actions
    }

    /// The panes an arrangement moves by itself (a pane focused, one closed),
    /// a line per window under one reply, which lets go of the windows as a
    /// verb's does.
    pub(super) fn send_pane_moves(&mut self, now: Instant) -> Option<Action<W>> {
        let lines = self.aggregator.take_pane_moves();
        if lines.is_empty() {
            return None;
        }
        let id = self.fresh_reply_id();
        self.aggregator.tag_shifts(id);
        self.wait_for_reply(id, Waiter::PaneMoves, now);
        let markers = self.aggregator.markers();
        Some(Action::Send(
            markers.reply_wrapped_lines(id, &lines.join("\n")),
        ))
    }

    /// The windows a verb sent under `id` reshaped, released now its reply is
    /// in (or will never be), with a layout for any tmux left out of shape.
    fn release_shifts(&mut self, id: u64, actions: &mut Vec<Action<W>>) {
        let layouts = self.aggregator.release_shifts(id);
        if !layouts.is_empty() {
            actions.push(Action::Send(layouts));
        }
    }

    pub(super) fn on_reply(
        &mut self,
        id: u64,
        output: String,
        error: Option<String>,
    ) -> Vec<Action<W>> {
        let mut actions = Vec::new();
        if matches!(self.replies.get(&id), Some((Waiter::PaneMoves, _, _))) {
            self.aggregator.panes_moved(id, &output, error.is_none());
        }
        self.release_shifts(id, &mut actions);
        match self.replies.remove(&id) {
            // A caller that stopped waiting is the host's to ignore.
            Some((Waiter::Caller(w), _, _)) => {
                actions.push(Action::Answer(w, CommandReply { output, error }))
            }
            Some((Waiter::CallerRunShell(w, key), _, _)) => {
                actions.push(Action::Answer(
                    w,
                    run_shell::caller_reply(&output, &key, error),
                ));
            }
            Some((Waiter::Reads, _, _)) => self.reads.answered(),
            Some((Waiter::PaneMoves, _, _)) => {
                if let Some(error) = error {
                    debug!(id, error, "an arrangement's pane move was refused");
                }
            }
            Some((Waiter::ReportFailure, _, _)) => {
                messages(&mut actions, output.lines());
                // tmux answers a control client's `show-messages` or
                // `list-keys` inside the command's reply, never in a pane.
                let printed: Vec<&str> = output
                    .lines()
                    .filter(|line| super::super::parser::message_line(line).is_none())
                    .collect();
                if printed.iter().any(|line| !line.trim().is_empty()) {
                    actions.push(Action::Notify(Notice::Message(run_shell::clip_listing(
                        &printed.join("\n"),
                    ))));
                }
                if let Some(error) = error {
                    actions.push(Action::Notify(Notice::Error(error)));
                }
            }
            Some((Waiter::RunShell(key), _, _)) => {
                let relayed = run_shell::read_relayed(&output, &key);
                messages(&mut actions, relayed.before.into_iter());
                if let Some(error) = error {
                    actions.push(Action::Notify(Notice::Error(error)));
                }
                let notice = match relayed.answer {
                    Some((0, text)) if text.is_empty() => None,
                    Some((0, text)) => Some(Notice::Message(run_shell::clip_output(&text))),
                    Some((rc, text)) if text.is_empty() => {
                        Some(Notice::Error(format!("run-shell exited with status {rc}")))
                    }
                    Some((rc, text)) => Some(Notice::Error(format!(
                        "run-shell exited with status {rc}: {}",
                        run_shell::clip_output(&text)
                    ))),
                    None => None,
                };
                actions.extend(notice.map(Action::Notify));
            }
            None => debug!(id, "reply for an expired or unknown request"),
        }
        actions
    }

    /// M7. A timed-out reply's warning says what the link read after its
    /// command went out (`heard_since`), and one that times out on a link
    /// silent past [`SILENT_LINK_LIMIT`] marks it dead (`link_silent_for`).
    pub(super) fn expire_replies(&mut self, now: Instant) -> Vec<Action<W>> {
        let expired: Vec<u64> = self
            .replies
            .iter()
            .filter(|(_, (_, sent_at, _))| now.saturating_duration_since(*sent_at) >= REPLY_TIMEOUT)
            .map(|(id, _)| *id)
            .collect();
        let mut actions = Vec::new();
        for id in expired {
            self.release_shifts(id, &mut actions);
            let Some((waiter, _, lines_at)) = self.replies.remove(&id) else {
                continue;
            };
            let heard = self.heard_since(lines_at, now);
            if self.silent_for.is_none() {
                self.silent_for = heard.and_then(Heard::dead_for);
            }
            match waiter {
                Waiter::Caller(w) | Waiter::CallerRunShell(w, _) => {
                    warn_unanswered(id, heard, "command reply timed out");
                    actions.push(Action::Answer(
                        w,
                        CommandReply::failed(super::REPLY_TIMED_OUT),
                    ));
                }
                // M12: the reads asked for since still go out.
                Waiter::Reads => {
                    warn_unanswered(id, heard, "reads not answered in time");
                    self.reads.answered();
                }
                // A long `run-shell` is a legitimate reason for a late END
                // marker; with nobody waiting there is nothing to report.
                Waiter::ReportFailure | Waiter::RunShell(_) | Waiter::PaneMoves => {}
            }
        }
        actions
    }

    /// What the link read after a command went out, the link holding
    /// `lines_at` lines then: how many lines came since, and how long ago
    /// the last one did. `None` on a host that does not count.
    pub(super) fn heard_since(&self, lines_at: u64, now: Instant) -> Option<Heard> {
        let link = self.link?;
        Some(Heard {
            lines: link.lines.saturating_sub(lines_at),
            last_line_ago: link.last_at.map(|at| now.saturating_duration_since(at)),
        })
    }
}

/// What came from tmux after a command went out (`heard_since`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Heard {
    pub(super) lines: u64,
    pub(super) last_line_ago: Option<Duration>,
}

impl Heard {
    /// How long the link has been silent, when nothing at all came for
    /// [`SILENT_LINK_LIMIT`].
    fn dead_for(self) -> Option<Duration> {
        self.last_line_ago.filter(|ago| *ago >= SILENT_LINK_LIMIT)
    }
}

/// No lines since means the link went quiet; lines that kept coming were
/// read and matched no reply.
fn warn_unanswered(id: u64, heard: Option<Heard>, what: &str) {
    match heard {
        Some(heard) => tracing::warn!(
            id,
            lines_since = heard.lines,
            last_line_ago = ?heard.last_line_ago,
            "{what}"
        ),
        None => tracing::warn!(id, "{what}"),
    }
}

/// A `display-message` this client ran is answered inside its own block, so
/// it arrives as output, not as a notification.
fn messages<'a, W>(actions: &mut Vec<Action<W>>, lines: impl Iterator<Item = &'a str>) {
    for text in lines.filter_map(super::super::parser::message_line) {
        if !text.is_empty() {
            actions.push(Action::Notify(Notice::Message(text)));
        }
    }
}
