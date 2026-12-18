//! What Ctrl+C at an empty prompt checks in tmux before it sends EOF
//! (`tmux_formats::shell_in_front`, `constants::empty_prompt`): routed as the
//! UI sends it, and run by the tmux and the `sh` of this machine against real
//! panes. The nightly matrix runs it on each supported version, so a format a
//! version cannot read fails there.

// A test's own fixtures and helper processes: clippy.toml's bans hold for
// what ships.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::time::{Duration, Instant};

use tmuxy_core::command_router::{route_command, Route};
use tmuxy_core::constants::empty_prompt::{own_shell_in_front, SHELL_HOLDS_TERMINAL};
use tmuxy_core::constants::tmux_formats::shell_in_front;

/// What the check says of `pane`, once its program is `command`: polled,
/// since a pane's program is exec'd after the pane exists. The duration is a
/// ceiling, never a wait.
fn check_once_running(server: &common::ScratchServer, pane: &str, command: &str) -> String {
    let shown = |format: &str| server.tmux(&["display-message", "-p", "-t", pane, format]);
    wait_for(&format!("{pane} to run {command}"), || {
        (shown("#{pane_current_command}") == command).then(|| shown(&shell_in_front()))
    })
}

#[test]
fn a_shell_in_front_is_told_from_a_program_and_a_login_shell_counts() {
    assert!(
        std::process::Command::new("zsh")
            .args(["-fc", "true"])
            .status()
            .is_ok_and(|status| status.success()),
        "this test starts a zsh; bin/install-dev-tools installs it"
    );
    let server = common::ScratchServer::with_session("shell-front", 80, 24);
    let split = |command: &str| {
        server.tmux(&[
            "split-window",
            "-d",
            "-P",
            "-F",
            "#{pane_id}",
            "-t",
            "work",
            command,
        ])
    };
    let sleeping = split("sleep 60");
    // A login shell's argv[0] is `-bash`; tmux drops the `-`.
    let login = split("bash -c 'exec -a -bash bash --norc --noprofile'");
    // Not `sh`: macOS's /bin/sh runs bash, so tmux names it `bash` there.
    let zsh = split("exec zsh -f");

    assert_eq!(check_once_running(&server, &sleeping, "sleep"), "0");
    assert_eq!(check_once_running(&server, &login, "bash"), "1");
    assert_eq!(check_once_running(&server, &zsh, "zsh"), "1");
}

/// The UI's `InterruptOrEof` line for `pane` (`interruptOrEof` in
/// `commandHelpers.ts`), spelled as it is there.
fn ctrl_c_line(pane: &str) -> String {
    format!(
        "if-shell -F -t {pane} '{}' {{ if-shell -t {pane} '{}' {{ send-keys -t {pane} C-d }} {{ send-keys -t {pane} C-c }} }} {{ send-keys -t {pane} C-c }}",
        own_shell_in_front(),
        SHELL_HOLDS_TERMINAL
    )
}

/// The line reaches tmux as written, both checks and the three sends on one
/// line, so no rewrite can take a send out of its check.
#[test]
fn the_ctrl_c_line_is_routed_whole() {
    let line = ctrl_c_line("%7");
    assert_eq!(route_command(&line, None), Route::ControlMode(line.clone()));
}

/// Polls until `done` answers, failing with `what` at the ceiling. The
/// duration is a ceiling, never a wait.
fn wait_for<T>(what: &str, mut done: impl FnMut() -> Option<T>) -> T {
    let started = Instant::now();
    loop {
        if let Some(value) = done() {
            return value;
        }
        assert!(started.elapsed() < Duration::from_secs(30), "never: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// A scratch server's panes, each asked the way a test needs.
struct Panes<'a>(&'a common::ScratchServer);

impl Panes<'_> {
    fn screen(&self, pane: &str) -> String {
        self.0.tmux(&["capture-pane", "-p", "-t", pane])
    }

    fn alive(&self, pane: &str) -> bool {
        let panes = self.0.tmux(&["list-panes", "-a", "-F", "#{pane_id}"]);
        panes.lines().any(|id| id == pane)
    }

    fn type_line(&self, pane: &str, line: &str) {
        self.0.tmux(&["send-keys", "-t", pane, "-l", "--", line]);
        self.0.tmux(&["send-keys", "-t", pane, "Enter"]);
    }

    /// Waits until the last line `pane` drew starts with `text`.
    fn wait_for_last_line(&self, pane: &str, text: &str) {
        wait_for(&format!("{pane} to end on {text:?}"), || {
            let screen = self.screen(pane);
            screen
                .trim_end()
                .lines()
                .last()
                .is_some_and(|line| line.starts_with(text))
                .then_some(())
        });
    }

    /// A pane whose own shell is bash at its line editor, drawing `READY>`.
    fn at_a_bash_prompt(&self) -> String {
        let pane = self
            .0
            .tmux(&["split-window", "-d", "-P", "-F", "#{pane_id}", "-t", "work"]);
        self.type_line(&pane, "exec bash --norc --noprofile");
        wait_for(&format!("{pane} to run bash"), || {
            let running = [
                "display-message",
                "-p",
                "-t",
                &pane,
                "#{pane_current_command}",
            ];
            (self.0.tmux(&running) == "bash").then_some(())
        });
        self.type_line(&pane, "PS1='READY> '");
        self.wait_for_last_line(&pane, "READY>");
        self.0.tmux(&["select-layout", "-t", "work", "tiled"]);
        pane
    }

    /// Ctrl+C at what the UI took for an empty prompt of `pane`, run as
    /// control mode runs a line: parsed from a string, braces and all.
    fn ctrl_c(&self, pane: &str) {
        let file = self.0.home.join("ctrl-c.tmux");
        std::fs::write(&file, ctrl_c_line(pane)).unwrap();
        self.0.tmux(&["source-file", file.to_str().unwrap()]);
    }
}

/// EOF answers a script's own question with its default and leaves a script
/// that reads nothing running, so only a shell waiting at its line editor
/// gets it. tmux names every pane here `bash`. A marker is spelled `$((6*7))`
/// so the typed line never holds the `42` its output does.
#[test]
fn ctrl_c_is_eof_only_for_a_shell_waiting_at_its_own_prompt() {
    let server = common::ScratchServer::with_session("ctrl-c-eof", 120, 40);
    // The panes start as a plain `sh` in a home with no startup files.
    server.tmux(&[
        "set-environment",
        "-g",
        "HOME",
        server.home.to_str().unwrap(),
    ]);
    server.tmux(&["set-option", "-g", "default-shell", "/bin/sh"]);
    let panes = Panes(&server);

    // A script the shell runs, waiting at its own question.
    let asking = panes.at_a_bash_prompt();
    panes.type_line(
        &asking,
        r#"bash -c 'read -p "sure? " a; echo "GOT-$((6*7))[$a]"'"#,
    );
    panes.wait_for_last_line(&asking, "sure?");
    panes.ctrl_c(&asking);
    panes.wait_for_last_line(&asking, "READY>");
    assert!(
        !panes.screen(&asking).contains("GOT-42["),
        "the script was answered"
    );

    // The same question typed at the prompt: the shell reads it, but not with
    // its line editor.
    panes.type_line(&asking, r#"read -p "again? " a; echo "GOT-$((6*7))[$a]""#);
    panes.wait_for_last_line(&asking, "again?");
    panes.ctrl_c(&asking);
    panes.wait_for_last_line(&asking, "READY>");
    assert!(
        !panes.screen(&asking).contains("GOT-42["),
        "the read was answered"
    );

    // A shell started inside the pane's shell stays: the pane is not its own.
    let nested = panes.at_a_bash_prompt();
    panes.type_line(&nested, "bash --norc --noprofile");
    panes.type_line(&nested, "PS1='NESTED> '");
    panes.wait_for_last_line(&nested, "NESTED>");
    panes.ctrl_c(&nested);
    panes.type_line(&nested, "echo STILL-$((6*7))");
    wait_for("the nested shell to answer", || {
        panes.screen(&nested).contains("STILL-42").then_some(())
    });
    panes.wait_for_last_line(&nested, "NESTED>");

    // A pane started on a script that reads one key with the terminal raw:
    // the interrupt ends it and its pane. EOF would have been the key, and
    // the script would sleep on past this wait's ceiling.
    let started = server.tmux(&[
        "split-window",
        "-d",
        "-P",
        "-F",
        "#{pane_id}",
        "-t",
        "work",
        r#"bash -c 'read -n1 -p "key? " k; sleep 600'"#,
    ]);
    panes.wait_for_last_line(&started, "key?");
    panes.ctrl_c(&started);
    wait_for("the script's pane to close", || {
        (!panes.alive(&started)).then_some(())
    });

    // The pane's own shell at an empty prompt: EOF, and the pane is gone.
    let own = panes.at_a_bash_prompt();
    panes.ctrl_c(&own);
    wait_for("the shell's pane to close", || {
        (!panes.alive(&own)).then_some(())
    });
    assert!(panes.alive(&asking) && panes.alive(&nested));

    // Where the session starts every pane on a `default-command`, a pane
    // started on it is still the pane's own shell. tmux runs the command
    // through the default shell, and bash becomes a lone command it is given.
    server.tmux(&["set-option", "-g", "default-shell", "/bin/bash"]);
    server.tmux(&[
        "set-option",
        "-g",
        "default-command",
        "bash --norc --noprofile",
    ]);
    let by_default = server.tmux(&["split-window", "-d", "-P", "-F", "#{pane_id}", "-t", "work"]);
    panes.type_line(&by_default, "PS1='READY> '");
    panes.wait_for_last_line(&by_default, "READY>");
    let shown = |format: &str| server.tmux(&["display-message", "-p", "-t", &by_default, format]);
    assert_eq!(
        shown(&own_shell_in_front()),
        "1",
        "started on {:?}",
        shown("#{pane_start_command}")
    );
    panes.ctrl_c(&by_default);
    wait_for("the default command's pane to close", || {
        (!panes.alive(&by_default)).then_some(())
    });
}
