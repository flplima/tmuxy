//! `tmuxy-server session save` then `session restore` against a real tmux:
//! what a snapshot holds comes back as itself. A folder and a window name are
//! text a program can choose (a shell `cd`s anywhere, a program names its
//! window), and tmux reads a start directory and a new window's name as a
//! format: `#S` would become the session's name, and `#(…)` would run.
//!
//! Needs a `tmux` binary; the socket name is unique per process, and no
//! control-mode client is attached.

// A test starts its own processes: clippy.toml's spawn ban holds for what
// ships.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "common/poll.rs"]
mod poll;
#[path = "../../tmuxy-core/tests/common/scratch.rs"]
mod scratch;
#[path = "common/verb.rs"]
mod verb;
use poll::eventually;
use verb::{stderr, stdout, verb_in};

#[test]
fn a_restore_brings_back_a_folder_and_a_name_holding_formats_as_text() {
    let s = scratch::ScratchServer::with_session("session-restore", 100, 30);
    let folder = s.home.join("a#Sb");
    std::fs::create_dir_all(&folder).unwrap();
    let folder = folder.canonicalize().unwrap().display().to_string();
    let marker = |n: u8| s.home.join(format!("ran-{n}"));
    let name = |n: u8| format!("#(touch {})", marker(n).display());
    // Made the way tmux reads them: each `#` doubled comes out as one.
    let doubled = |text: &str| text.replace('#', "##");
    s.tmux(&[
        "new-session",
        "-d",
        "-s",
        "keep",
        "-n",
        &doubled(&name(0)),
        "-c",
        &doubled(&folder),
    ]);
    s.tmux(&[
        "split-window",
        "-d",
        "-t",
        "keep:0",
        "-c",
        &doubled(&folder),
    ]);
    s.tmux(&[
        "new-window",
        "-d",
        "-t",
        "keep:1",
        "-n",
        &doubled(&name(1)),
        "-c",
        &doubled(&folder),
    ]);
    let folders = || {
        s.tmux(&[
            "list-panes",
            "-s",
            "-t",
            "=keep",
            "-F",
            "#{pane_current_path}",
        ])
    };
    let all_in_folder = || {
        let listed = folders();
        listed.lines().count() == 3 && listed.lines().all(|l| l == folder)
    };
    eventually("the three shells", all_in_folder);

    let verb = |args: &[&str]| {
        let out = verb_in(&s.home, &s.socket, None, args);
        assert_eq!(out.status.code(), Some(0), "{args:?}: {}", stderr(&out));
        stdout(&out)
    };
    verb(&["session", "save", "keep"]);
    s.tmux(&["kill-session", "-t", "=keep"]);
    assert_eq!(verb(&["session", "restore", "keep"]).trim(), "keep");

    eventually("the three panes, restored", || {
        folders().lines().count() == 3
    });
    eventually("their shells", || folders().lines().all(|l| !l.is_empty()));
    assert_eq!(folders(), [folder.as_str(); 3].join("\n"));
    assert_eq!(
        s.tmux(&["list-windows", "-t", "=keep", "-F", "#{window_name}"]),
        format!("{}\n{}", name(0), name(1))
    );
    for n in [0, 1] {
        assert!(!marker(n).exists(), "a window name ran as a command");
    }
}
