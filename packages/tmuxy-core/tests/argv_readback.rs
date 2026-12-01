//! A control line built from any argv reads back as that argv in tmux's
//! parser. An integration test, so argv needs no edge to tmux_command.

use proptest::prelude::*;
use tmuxy_core::argv::control_line;
use tmuxy_core::tmux_command::{parse, unquote};

/// Pieces that mean something to tmux's parser, a shell or a terminal.
/// No C1 control: `unquote` reads an octal escape as one ASCII byte only.
const PIECES: &[&str] = &[
    "a",
    " ",
    "-",
    "--",
    ";",
    "\\;",
    "\\",
    "{",
    "}",
    "'",
    "\"",
    "#",
    "#(id)",
    "#{pane_id}",
    "$HOME",
    "${X}",
    "~",
    "`",
    "%1",
    ":",
    "\n",
    "\t",
    "\x1b",
    "é",
    "日本",
    "🙂",
];

fn word() -> impl Strategy<Value = String> {
    prop::collection::vec(prop::sample::select(PIECES), 0..10).prop_map(|p| p.concat())
}

proptest! {
    /// Any argv, whatever its words hold, goes out as one line that tmux's
    /// parser reads as one command with exactly those words.
    #[test]
    fn a_control_line_reads_back_as_the_argv_it_was(
        args in prop::collection::vec(word(), 0..6),
    ) {
        let argv: Vec<String> = std::iter::once("set-option".to_string()).chain(args).collect();
        let line = control_line(&argv);
        prop_assert!(!line.contains('\n'), "{line}");
        let list = parse(&line);
        let commands: Vec<_> = list.top_level().collect();
        prop_assert_eq!(commands.len(), 1, "{}", line);
        let read: Vec<Option<String>> =
            commands[0].words().iter().map(|w| unquote(w)).collect();
        let wanted: Vec<Option<String>> = argv.iter().cloned().map(Some).collect();
        prop_assert_eq!(read, wanted, "{}", line);
    }
}
