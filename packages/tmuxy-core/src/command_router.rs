//! The one routing policy for commands a client asks tmuxy to run.
//!
//! Both transports reach it through `host::command` (the `RunTmuxCommand` and
//! `QueryTmux` client commands) and only write the answer to their monitor's
//! command channel. A policy duplicated per transport drifts: the desktop's
//! copy once ran single-line commands as external subprocesses with a
//! session-target rewrite that overrode the frontend's window/pane pin.
//!
//! What the policy says, of every command a client sends — each control-mode
//! line of it, and each command of each line, wherever tmux would split them,
//! inside `{ … }` blocks too (X5 in `docs/INVARIANTS.md`):
//! - `resize-window` is refused: sizing goes through `set_client_size`, which
//!   reconciles every client's viewport; a raw resize from one client would
//!   override the others (and a stale connection's).
//! - `new-window` is rewritten to `splitw ; breakp`, keeping any pin around
//!   it (and in place, inside a block): `new-window` crashes tmux 3.5a with a
//!   control-mode client attached.
//! - a `select-window -t @N` gets the client's session (`-t '=<session>:@N'`):
//!   tmux resolves a bare window id to the group member active last, so in
//!   a session group (the desktop's second window) a tab picked in one
//!   window moved the other's.
//! - a blank line is left out: an empty line detaches the control-mode
//!   client, which is the monitor's own connection.
//! - typed text holding a `#{` is cut into one `send-keys -l` per piece
//!   (`tmux_compat::split_format_literals`): tmux 3.7a expands it.
//! - everything else goes to control mode **byte-identical**, but for the
//!   frontend's `\;` separators, written as the bare `;` a control-mode line
//!   reads (here, and nowhere after). No other target is added: an untargeted
//!   command after a `select-window ; select-pane` pin inherits the queue's
//!   current target, which is exactly what the pin established, whereas a
//!   session target is resolved late against the session's live current
//!   window and loses a race with any other client.
//!
//! `tmuxy run` ([`route_cli_run`], in `cli_run`) is narrower: it runs only the commands
//! that read, arrange or close, by name, with every argument quoted.
//!
//! A query runs only commands that read (X6): a mutation sent as a query
//! skipped what the mutation path does around it — the queue that keeps a
//! client's mutations in order, the `run-shell` relay that keeps tmux 3.4 out
//! of a view-mode tmuxy does not draw, the report of an `%error`. None of
//! this is an access boundary: a client may run any command it likes, as a
//! mutation.

use std::borrow::Cow;

use crate::control_mode::control_mode_lines;
use crate::tmux_command::{self, RESIZE_WINDOW};

mod cli_run;
pub use cli_run::{route_cli_run, run_verbs, CliRun};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Route {
    /// Not run at all; the reason is for the log.
    Blocked(&'static str),
    /// Sent down the monitor's control-mode connection as-is.
    ControlMode(String),
}

/// The commands a query may run: tmux's reads, by name and alias.
const READ_VERBS: &[&str] = &[
    "capture-pane",
    "capturep",
    "display-message",
    "display",
    "has-session",
    "has",
    "list-buffers",
    "lsb",
    "list-clients",
    "lsc",
    "list-commands",
    "lscm",
    "list-keys",
    "lsk",
    "list-panes",
    "lsp",
    "list-sessions",
    "ls",
    "list-windows",
    "lsw",
    "show-buffer",
    "showb",
    "show-environment",
    "showenv",
    "show-hooks",
    "show-messages",
    "showmsgs",
    "show-options",
    "show",
    "show-prompt-history",
    "showphist",
    "show-window-options",
    "showw",
];

/// Why `resize-window` is never run: tmuxy sizes each window to its clients'
/// viewports (`set_client_size`), and a resize from outside is unreliable
/// with control mode attached (tmux ignores it).
pub(crate) const RESIZE_WINDOW_REFUSAL: &str =
    "resize-window is blocked — it is unreliable with control mode attached \
     (ignored when sent externally), and tmuxy sizes windows to its clients. Use resize-pane.";

fn plain_lines(command: &str) -> impl Iterator<Item = Cow<'_, str>> {
    control_mode_lines(command).map(|line| tmux_command::parse(line).with_plain_separators())
}

/// `size` is the viewport a freshly created window should be sized to, when
/// one client has reported one.
pub fn route_command(command: &str, session: &str, size: Option<(u32, u32)>) -> Route {
    // The verb only: the full command is admitted at trace level `full`
    // (docs/TRACING.md).
    tracing::debug!(
        verb = command.split_whitespace().next().unwrap_or(""),
        command,
        "run command"
    );
    let mut lines = Vec::new();
    for line in plain_lines(command) {
        let pinned = tmux_command::parse(&line).pin_window_selects_to(session);
        let line = pinned.map(Cow::Owned).unwrap_or(line);
        let list = tmux_command::parse(&line);
        if list.runs(&RESIZE_WINDOW) {
            return Route::Blocked(RESIZE_WINDOW_REFUSAL);
        }
        if let Some(rewritten) = list.rewrite_new_window(session, size) {
            lines.push(rewritten);
        } else if let Some(split) = crate::tmux_compat::split_format_literals(&list) {
            lines.extend(split);
        } else {
            lines.push(line.to_string());
        }
    }
    if lines.is_empty() {
        return Route::Blocked("empty command");
    }
    Route::ControlMode(lines.join("\n"))
}

/// Refused unless every command in it reads; then as it came but for its `\;`
/// separators.
pub fn route_query(command: &str) -> Route {
    tracing::debug!(
        verb = command.split_whitespace().next().unwrap_or(""),
        "run query"
    );
    let lines: Vec<String> = plain_lines(command).map(Cow::into_owned).collect();
    let lists: Vec<_> = lines.iter().map(|line| tmux_command::parse(line)).collect();
    let mut verbs = lists.iter().flat_map(|list| list.every().map(|c| c.verb()));
    let Some(first) = verbs.next() else {
        return Route::Blocked("empty command");
    };
    if !std::iter::once(first)
        .chain(verbs)
        .all(|verb| READ_VERBS.contains(&verb))
    {
        return Route::Blocked("a query only reads; send a mutation with run_tmux_command");
    }
    Route::ControlMode(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pinned_list_reaches_tmux_untouched_but_for_its_session() {
        // The regression: the frontend pins a split to the tab the user sees.
        // Any rewrite of the final command — a session target in particular —
        // hands the split to whatever window tmux is on when it runs. Only
        // the frontend's separator changes, to the one control mode reads,
        // and the pin's window id gets the client's session.
        let pinned =
            "select-window -t @19 \\; select-pane -t %48 \\; splitw -h -c \"#{pane_current_path}\"";
        assert_eq!(
            route_command(pinned, "tmuxy", None),
            Route::ControlMode(
                "select-window -t '=tmuxy:@19' ; select-pane -t %48 ; splitw -h -c \"#{pane_current_path}\""
                    .to_string()
            )
        );
    }

    /// A tab picked in a group member's window moves that member, never the
    /// one active last (tmux's pick for a bare `@N`): the session is the
    /// client's, on every `select-window` by id, wherever it sits.
    #[test]
    fn a_window_selected_by_id_is_selected_in_the_clients_session() {
        for (sent, routed) in [
            ("select-window -t @3", "select-window -t '=tmuxy+2:@3'"),
            ("selectw -t @3", "selectw -t '=tmuxy+2:@3'"),
            ("select-window -Tt @3", "select-window -Tt '=tmuxy+2:@3'"),
            (
                "if-shell -F 1 { selectw -t @3 } ; select-window -t @4",
                "if-shell -F 1 { selectw -t '=tmuxy+2:@3' } ; select-window -t '=tmuxy+2:@4'",
            ),
            // An index, a neighbour or a session-qualified target is the
            // client's already.
            ("select-window -t :2", "select-window -t :2"),
            ("select-window -t work:@3", "select-window -t work:@3"),
            ("next-window", "next-window"),
            ("select-pane -t %3", "select-pane -t %3"),
        ] {
            assert_eq!(
                route_command(sent, "tmuxy+2", None),
                Route::ControlMode(routed.to_string()),
                "{sent}"
            );
        }
    }

    /// A long verb is tmux's own name for the command and reaches it as
    /// written; a `\;` inside a quoted literal is text, not a separator.
    #[test]
    fn long_verbs_and_quoted_separators_go_out_as_written() {
        for cmd in [
            "split-window -h",
            "kill-pane -t %1",
            "select-pane -t %1 ; break-pane -d",
            "send-keys -t %1 -l -- 'a \\; b'",
        ] {
            assert_eq!(
                route_command(cmd, "tmuxy", None),
                Route::ControlMode(cmd.to_string())
            );
        }
    }

    /// Typed text with a `#{` reaches tmux 3.7a as pieces it cannot expand,
    /// on every transport (tmux_compat::split_format_literals).
    #[test]
    fn typed_formats_are_cut_where_tmux_would_expand_them() {
        assert_eq!(
            route_command("send-keys -t %1 -l -- 'x#{pane_id}'\nsend-keys -t %1 Enter", "tmuxy", None),
            Route::ControlMode(
                "send-keys -t %1 -l -- 'x#'\nsend-keys -t %1 -l -- '{pane_id}'\nsend-keys -t %1 Enter"
                    .to_string()
            )
        );
    }

    #[test]
    fn an_untargeted_command_gets_no_target() {
        for cmd in ["splitw -v", "copy-mode", "send-keys -l 'x'", "killp"] {
            assert_eq!(
                route_command(cmd, "tmuxy", None),
                Route::ControlMode(cmd.to_string())
            );
        }
    }

    #[test]
    fn resize_window_is_refused_wherever_it_sits_in_the_list() {
        assert!(matches!(
            route_command("resize-window -x 80 -y 24", "tmuxy", None),
            Route::Blocked(_)
        ));
        assert!(matches!(
            route_command("select-window -t @1 \\; resizew -x 80 -y 24", "tmuxy", None),
            Route::Blocked(_)
        ));
    }

    #[test]
    fn new_window_is_rewritten_and_keeps_its_pin() {
        let routed = route_command(
            "select-window -t @2 \\; select-pane -t %5 \\; new-window",
            "tmuxy",
            Some((120, 40)),
        );
        let Route::ControlMode(cmd) = routed else {
            panic!("new-window must route to control mode, got {routed:?}");
        };
        assert!(
            cmd.starts_with("select-window -t '=tmuxy:@2' ; select-pane -t %5 ;"),
            "{cmd}"
        );
        assert!(cmd.contains("splitw") && cmd.contains("breakp"), "{cmd}");
        assert!(!cmd.contains("new-window"), "{cmd}");
        assert!(cmd.contains("resizew -x 120 -y 40"), "{cmd}");
    }

    /// X5: whatever way a command list is written, the policy sees each of
    /// its commands — each of these once reached tmux unrefused.
    #[test]
    fn resize_window_is_refused_however_the_list_is_written() {
        for cmd in [
            "select-pane -t %1\nresizew -x 1 -y 1",
            "select-pane -t %1 ; resizew -x 1 -y 1",
            "display \"\\\"\" \\; resizew -x 1 -y 1",
            "display \\' \\; resizew -x 1 -y 1",
            "resize-w -x 1 -y 1",
            "if-shell -F 1 { resizew -x 10 -y 10 }",
            "select-pane -t %1 \\; if -F 1 { display x } { if -F 1 { resize-w -x 1 } }",
        ] {
            assert!(
                matches!(route_command(cmd, "tmuxy", None), Route::Blocked(_)),
                "{cmd:?}"
            );
        }
    }

    /// A binding's `new-window` keeps what it named — its name, directory,
    /// `-d` and command — in the tab it becomes; a window index has no place
    /// in a tab and goes, and a command's own `-d` is the command's.
    #[test]
    fn new_window_keeps_its_name_directory_and_command() {
        assert_eq!(
            route_command(
                "new-window -dt work:3 -n build -c \"#{pane_current_path}\" htop -d 2",
                "tmuxy",
                None
            ),
            Route::ControlMode(
                "splitw -t 'tmuxy' -c '#{pane_current_path}' -- 'htop -d 2' ; breakp -d -n 'build' ; select-pane -t 'tmuxy'"
                    .to_string()
            )
        );
    }

    /// X5: a `new-window` on any line, or after a bare `;`, is rewritten like
    /// one after `\;`; the lines around it go out as they came.
    #[test]
    fn new_window_is_rewritten_on_whatever_line_it_sits() {
        for cmd in [
            "display-message -p x\nnew-window",
            "display-message -p x ; neww",
            "display-message -p x ; new-w",
        ] {
            let Route::ControlMode(routed) = route_command(cmd, "tmuxy", None) else {
                panic!("{cmd:?} routes");
            };
            assert!(routed.starts_with("display-message -p x"), "{routed:?}");
            assert!(routed.contains("splitw -t 'tmuxy' ; breakp"), "{routed:?}");
            assert!(
                !routed.contains("new-w") && !routed.contains("neww"),
                "{routed:?}"
            );
        }
    }

    /// X5: a `new-window` inside a `{ … }` block — a conditional binding, a
    /// menu item — is rewritten in place, and the block keeps its shape. A
    /// binding with blocks and nothing to rewrite reaches tmux untouched.
    #[test]
    fn brace_blocks_are_routed_whole() {
        assert_eq!(
            route_command(
                "select-pane -t %5 \\; if-shell -F 1 { new-window }",
                "tmuxy",
                None
            ),
            Route::ControlMode(
                "select-pane -t %5 ; if-shell -F 1 { splitw -t 'tmuxy' ; breakp }".to_string()
            )
        );
        let binding = "select-window -t @1 \\; select-pane -t %1 \\; if-shell -F -t = \
                       \"#{||:#{mouse_any_flag},#{pane_in_mode}}\" { select-pane -t = ; send-keys -M } \
                       { display-menu -x M Kill X { kill-pane } Float f { break-pane -W } }";
        assert_eq!(
            route_command(binding, "tmuxy", None),
            Route::ControlMode(
                binding
                    .replace("\\;", ";")
                    .replace("select-window -t @1", "select-window -t '=tmuxy:@1'")
            )
        );
    }

    /// A line for a preview (`previewLine` in the UI's `commandHelpers.ts`)
    /// is staged, then pasted inside one `if-shell` on the pane's widget tag:
    /// it reaches tmux as written, the check and the paste on one line, so
    /// no rewrite can take the paste out of the check.
    #[test]
    fn a_preview_line_reaches_tmux_inside_its_check() {
        let line = format!(
            "set-buffer -b tmuxy-preview-7 -- \"\\173\\042emit\\042:\\173\\042x\\042:\\042\\044(rm -rf \\176)\\042\\175\\175\\012\"\n\
             if-shell -F -t %7 '{}' \
             {{ paste-buffer -d -b tmuxy-preview-7 -t %7 }} {{ delete-buffer -b tmuxy-preview-7 }}",
            crate::preview::pane_previews_format()
        );
        assert_eq!(
            route_command(&line, "tmuxy", None),
            Route::ControlMode(line.clone())
        );
    }

    /// Typed text is one `send-keys` per line, and reaches tmux line for line;
    /// a blank line never does — an empty line detaches the control client.
    #[test]
    fn lines_go_out_as_they_came_and_blank_ones_not_at_all() {
        let typed = "send-keys -t %3 -l -- 'a;b'\nsend-keys -t %3 Enter\nsend-keys -t %3 -l -- 'c'";
        assert_eq!(
            route_command(typed, "tmuxy", None),
            Route::ControlMode(typed.to_string())
        );
        assert_eq!(
            route_command(
                "display-message -p a\n\n  \ndisplay-message -p b\n",
                "tmuxy",
                None
            ),
            Route::ControlMode("display-message -p a\ndisplay-message -p b".to_string())
        );
        for blank in ["", "\n", " \n\n"] {
            assert!(
                matches!(route_command(blank, "tmuxy", None), Route::Blocked(_)),
                "{blank:?}"
            );
        }
    }

    /// X6: every read the app and its tests send as a query still routes, as
    /// it came.
    #[test]
    fn a_query_that_reads_routes_as_it_came() {
        for query in [
            "display-message -p caught-up",
            "display-message -p -F '#{socket_path}'",
            "display -p -t %9 \"#{pane_id}\"",
            "list-windows -a -F '#{session_name} #{window_id}'",
            "list-panes -a -F '#{pane_id}\t#{window_id}'",
            "list-panes -t @3",
            "capture-pane -p -e -t %1 -S -10 -E 0",
        ] {
            assert_eq!(
                route_query(query),
                Route::ControlMode(query.to_string()),
                "{query:?}"
            );
        }
        assert_eq!(
            route_query("show-options -gqv @x \\; list-keys -T root"),
            Route::ControlMode("show-options -gqv @x ; list-keys -T root".to_string())
        );
    }

    /// X6: a query that would change anything — on its own, later in the
    /// list, or on another line — is refused; it belongs to
    /// `run_tmux_command`.
    #[test]
    fn a_query_that_would_change_anything_is_refused() {
        for query in [
            "run-shell 'echo hi'",
            "new-window",
            "resizew -x 10",
            "kill-server",
            "display-message -p x ; kill-pane",
            "display-message -p x \\; run-shell true",
            "display-message -p x\nsend-keys -t %1 y",
            "display-m -p x",
            "display-message -p x { kill-pane }",
            "",
            "\n",
        ] {
            assert!(matches!(route_query(query), Route::Blocked(_)), "{query:?}");
        }
    }
}
