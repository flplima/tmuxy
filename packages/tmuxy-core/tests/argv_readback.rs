//! A control line built from any argv reads back as that argv in tmux's
//! parser, and `TmuxLiteral` round-trips special strings (`;`, `#{...}`,
//! `#(...)`, `#[...]`, quotes, spaces) through real tmux and matches the bash
//! `_contract` mirror. An integration test, so argv needs no edge to
//! `tmux_command`.

#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "common/scratch.rs"]
mod scratch;

use std::path::Path;
use std::process::Command;

use proptest::prelude::*;
use tmuxy_core::argv::{control_line, format_literal, TmuxLiteral};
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

/// Real-tmux round-trip: trailing `;` (including `;` alone and `\;`),
/// `#{...}`, `#(...)`, `#S`, and `#[...]` all survive `TmuxLiteral` intact
/// across direct tmux argv (`set-option`, `display-message`, `rename-window`,
/// `split-window -c`) and `run-shell` (1-pass and 2-pass format expansion).
#[test]
fn tmux_literal_round_trips_semicolons_and_formats_through_real_tmux() {
    let s = scratch::ScratchServer::with_session("argv-readback", 80, 24);
    let marker = s.home.join("must-not-exist");
    let cmd_format = format!("#(touch {})", marker.display());

    let cases = [
        "plain",
        "trailing;",
        ";",
        "escaped\\;",
        "a;b",
        "#{pane_id}",
        "#S",
        &cmd_format,
        "#[fg=red]hi#[default]",
        "##[x",
        "a#b#[c;",
        // Omit `$` from direct tmux-argv samples: tmux 3.4's `args_escape`
        // escapes `$` as `\$` inside quoted argv words and its own parser
        // leaves the backslash literal (fixed in tmux 3.5). `$HOME` is
        // exercised via `for_shell` below and in control-mode/bash parity tests.
        "it's \"quoted\" ~;",
    ];

    // 1. Direct tmux argv (0 format passes): set-option stores exact text,
    //    followed by a second command in the same list to prove trailing `;`
    //    never splits the command list.
    for (i, sample) in cases.iter().enumerate() {
        let opt = format!("@rb-opt-{i}");
        let encoded = TmuxLiteral::new(sample).for_argv();
        let check = s.tmux(&[
            "set-option",
            "-g",
            &opt,
            &encoded,
            ";",
            "display-message",
            "-p",
            "AFTER",
        ]);
        assert_eq!(check, "AFTER", "argv list split on {sample:?}");
        assert_eq!(
            s.tmux(&["display-message", "-p", &format!("#{{{opt}}}")]),
            *sample,
            "for_argv round-trip failed for {sample:?}"
        );
    }

    // 2. Direct tmux argv (1 format pass): display-message -p expands formats,
    //    and for_format_argv brings every sample back verbatim without running
    //    `#(...)`.
    for sample in cases {
        let encoded = TmuxLiteral::new(sample).for_format_argv();
        let out = s.tmux(&["display-message", "-p", "--", &encoded]);
        assert_eq!(out, sample, "for_format_argv failed for {sample:?}");
    }

    // 3. Window rename & start directory (`-c`): `#`, `#[...]`, and trailing
    //    `;` survive `rename-window` and `split-window -c`.
    let tricky_name = format!("tab#S #[fg=red] {} ;", cmd_format);
    let encoded_name = TmuxLiteral::new(&tricky_name).for_format_argv();
    s.tmux(&["rename-window", "-t", "work:0", "--", &encoded_name]);
    assert_eq!(
        s.tmux(&["display-message", "-p", "-t", "work:0", "#{window_name}"]),
        tricky_name
    );

    let tricky_dir = s.home.join("dir#S#[c;");
    std::fs::create_dir_all(&tricky_dir).unwrap();
    let dir_str = tricky_dir.canonicalize().unwrap().display().to_string();
    let encoded_dir = TmuxLiteral::new(&dir_str).for_format_argv();
    let pwd_file = s.home.join("split-pwd");
    let tmux_bin = tmuxy_core::session::tmux_path();
    s.tmux(&["wait-for", "-L", "rb-pwd"]);
    let probe_cmd = format!(
        "pwd -P > {}; {} -L {} wait-for -U rb-pwd; exec sleep 60",
        TmuxLiteral::new(&pwd_file.display().to_string()).for_shell(),
        TmuxLiteral::new(tmux_bin).for_shell(),
        TmuxLiteral::new(&s.socket).for_shell(),
    );
    s.tmux(&[
        "split-window",
        "-d",
        "-t",
        "work:0",
        "-c",
        &encoded_dir,
        "-P",
        "-F",
        "#{pane_id}",
        "sh",
        "-c",
        &probe_cmd,
    ]);
    s.tmux(&["wait-for", "-L", "rb-pwd"]);
    s.tmux(&["wait-for", "-U", "rb-pwd"]);
    let actual_dir = std::fs::read_to_string(&pwd_file).unwrap();
    assert_eq!(actual_dir.trim_end_matches('\n'), dir_str);

    // 4. `run-shell` (1 format pass for shell arg, 2 format passes for inner
    //    tmux format flag): verify both `for_run_shell_argv` and
    //    `for_run_shell_format_argv` through real `tmux run-shell`.
    let out_file = s.home.join("rs-out");
    for sample in cases {
        let opt = "@rb-rs-opt";
        let cmd1 = format!(
            "{} -L {} set-option -g {opt} {}",
            TmuxLiteral::new(tmux_bin).for_run_shell(),
            TmuxLiteral::new(&s.socket).for_run_shell(),
            TmuxLiteral::new(sample).for_run_shell_argv(),
        );
        s.tmux(&["run-shell", &cmd1]);
        assert_eq!(
            s.tmux(&["display-message", "-p", &format!("#{{{opt}}}")]),
            sample,
            "for_run_shell_argv failed for {sample:?}"
        );

        let cmd2 = format!(
            "{} -L {} display-message -p -- {} > {}",
            TmuxLiteral::new(tmux_bin).for_run_shell(),
            TmuxLiteral::new(&s.socket).for_run_shell(),
            TmuxLiteral::new(sample).for_run_shell_format_argv(),
            TmuxLiteral::new(&out_file.display().to_string()).for_run_shell(),
        );
        s.tmux(&["run-shell", &cmd2]);
        let got = std::fs::read_to_string(&out_file).unwrap();
        assert_eq!(
            got.strip_suffix('\n').unwrap_or(&got),
            sample,
            "for_run_shell_format_argv failed for {sample:?}"
        );
    }

    // Verify `for_shell` prevents `/bin/sh` from expanding `$HOME` or backticks.
    let shell_sample = "it's \"quoted\" $HOME ~;";
    let sh_out = Command::new("sh")
        .args([
            "-c",
            &format!("printf '%s' {}", TmuxLiteral::new(shell_sample).for_shell()),
        ])
        .output()
        .expect("sh runs");
    assert!(sh_out.status.success());
    assert_eq!(String::from_utf8(sh_out.stdout).unwrap(), shell_sample);

    assert!(
        !marker.exists(),
        "#(touch ...) must never execute when wrapped in TmuxLiteral"
    );
}

/// The bash `_lib` / `_contract` helpers mirror `TmuxLiteral` byte for byte on
/// every escaping layer.
#[test]
fn bash_lib_literal_helpers_match_tmux_literal() {
    let lib = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tmuxy-cli/bin/tmuxy/_lib");
    let cases = [
        "plain",
        "trailing;",
        ";",
        "escaped\\;",
        "#{pane_id}",
        "#(touch /tmp/x)",
        "#[fg=red]",
        "##[x",
        "a#b#[c;",
        "it's \"q\" $HOME ~;",
        "ends #",
        "###",
    ];
    for sample in cases {
        let script = r#"
source "$1"
printf '%s\0%s\0%s\0%s\0%s\0%s' \
  "$(format_literal "$2")" \
  "$(tmux_arg "$2")" \
  "$(tmux_format_arg "$2")" \
  "$(shquote "$2")" \
  "$(tmux_run_shell_arg "$2")" \
  "$(tmux_run_shell_format_arg "$2")"
"#;
        let out = Command::new("bash")
            .args(["-c", script, "_", lib.to_str().unwrap(), sample])
            .env_remove("TMUX")
            .env_remove("TMUX_PANE")
            .output()
            .expect("bash runs");
        assert!(
            out.status.success(),
            "bash failed on {sample:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        let parts: Vec<String> = out
            .stdout
            .split(|&b| b == 0)
            .map(|b| String::from_utf8(b.to_vec()).unwrap())
            .collect();
        let lit = TmuxLiteral::new(sample);
        let expected_shquote = format_literal(&format!("'{}'", sample.replace('\'', "'\\''")));
        assert_eq!(parts[0], lit.for_format(), "format_literal({sample:?})");
        assert_eq!(parts[1], lit.for_argv(), "tmux_arg({sample:?})");
        assert_eq!(
            parts[2],
            lit.for_format_argv(),
            "tmux_format_arg({sample:?})"
        );
        assert_eq!(parts[3], expected_shquote, "shquote({sample:?})");
        assert_eq!(
            parts[4],
            format_literal(&format!("'{}'", lit.for_argv().replace('\'', "'\\''"))),
            "tmux_run_shell_arg({sample:?})"
        );
        assert_eq!(
            parts[5],
            format_literal(&format!(
                "'{}'",
                lit.for_format_argv().replace('\'', "'\\''")
            )),
            "tmux_run_shell_format_arg({sample:?})"
        );
    }
}
