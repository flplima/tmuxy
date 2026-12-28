//! A tmux `Command` whose added words reach tmux as they were given, on
//! this machine or through ssh.

use std::ffi::OsStr;
use std::process::{Child, Command, Output, Stdio};

/// Over ssh the words after the destination are joined with spaces into one
/// line, which the remote login shell reads: a word holding a space, a `;`
/// or a `#` (a window's name, a folder, a format) would be split, run as a
/// second command or cut off as a comment. Every word added here is quoted
/// for that shell when the command goes through ssh, and left as it is when
/// tmux is run directly.
pub struct TmuxCommand {
    command: Command,
    over_ssh: bool,
}

/// `word` as it must be written after `ssh <dest> tmux …` to arrive whole.
pub fn remote_word(word: &str) -> String {
    crate::argv::shell_word(word)
}

impl TmuxCommand {
    pub(super) fn new(argv: &[String], over_ssh: bool) -> Self {
        let mut command = crate::process::command(&argv[0]);
        command.args(&argv[1..]);
        Self { command, over_ssh }
    }

    pub fn arg(&mut self, word: impl AsRef<str>) -> &mut Self {
        let word = word.as_ref();
        if self.over_ssh {
            self.command.arg(remote_word(word));
        } else {
            self.command.arg(word);
        }
        self
    }

    pub fn args<S: AsRef<str>>(&mut self, words: impl IntoIterator<Item = S>) -> &mut Self {
        for word in words {
            self.arg(word);
        }
        self
    }

    pub fn stdin(&mut self, cfg: impl Into<Stdio>) -> &mut Self {
        self.command.stdin(cfg);
        self
    }

    pub fn output(&mut self) -> std::io::Result<Output> {
        self.command.output()
    }

    pub fn spawn(&mut self) -> std::io::Result<Child> {
        self.command.spawn()
    }

    /// Every argument after the program, as the process will get them.
    pub fn get_args(&self) -> impl Iterator<Item = &OsStr> {
        self.command.get_args()
    }
}
