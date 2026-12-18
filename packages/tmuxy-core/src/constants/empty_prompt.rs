//! What tmux and `sh` check before Ctrl+C at what looks like an empty prompt
//! goes out as EOF (the UI's `InterruptOrEof`, `domain/commandHelpers.ts`).
//!
//! The UI sees only a screen, and on it a shell script's own question looks
//! like a prompt. EOF there answers the question with its default, so EOF is
//! sent only on proof that a shell's line editor is what waits: a check in
//! tmux, then one in `sh`. Anything else gets the interrupt.

use super::tmux_formats::shell_in_front;

/// `1` while the shell a pane was started as is the program in front of it:
/// [`shell_in_front`], and the pane was started on no command of its own (its
/// start command is empty, or the session's `default-command`, which tmux
/// reports quoted when it holds a space). A pane started on a script
/// (`split-window ./deploy.sh`, a widget, `tmuxy pane run`) is named like a
/// shell and leads its own terminal, so only its start command tells it apart.
pub fn own_shell_in_front() -> String {
    let started_as = |command: &str| format!("#{{==:#{{pane_start_command}},{command}}}");
    format!(
        "#{{&&:{},#{{||:{},{}}}}}",
        shell_in_front(),
        started_as("#{default-command}"),
        started_as("\"#{default-command}\"")
    )
}

/// The `sh` test that holds while a pane's shell waits at its line editor:
///
/// - the pane's own process leads the terminal's foreground process group. A
///   script the shell runs is in a group of its own, though tmux names both
///   `bash`, and so is a shell started inside the shell;
/// - the terminal is out of canonical mode, which is how a line editor
///   (readline, zle, fish) holds it. A `read` typed at the prompt or sourced
///   leaves it canonical.
///
/// It reads `#{pane_pid}` and `#{pane_tty}` only, which tmux makes: a name or
/// a title a program chose never reaches `sh`. Where `ps` has no `tpgid` the
/// test fails, and Ctrl+C stays the interrupt. It fails too where the default
/// shell stays as a wrapper around the `default-command` (dash does; bash and
/// zsh become the command): the wrapper is the pane's process, not the shell.
pub const SHELL_HOLDS_TERMINAL: &str = "t=$(ps -o tpgid= -p #{pane_pid}) && g=$(ps -o pgid= -p #{pane_pid}) && [ -n \"$t\" ] && [ $t -eq $g ] && stty -a <#{pane_tty} | grep -q -- -icanon";
