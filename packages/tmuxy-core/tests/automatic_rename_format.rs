//! The shipped `automatic-rename-format` in `tmuxy.defaults.conf`, evaluated
//! by the real `tmux` of this machine (and every tmux in the nightly matrix):
//! non-shell programs name the tab after themselves (`claude` for a dotted
//! version number, matching `program::program_name`), shells name it after the
//! directory (never empty even for `/` or an unreadable cwd), and wrapping it
//! in `CUSTOMIZE_TAB_FORMAT` via `set-option -wF` keeps every branch intact.

#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::path::Path;
use std::time::Duration;

use tmuxy_core::constants::SHELLS;
use tmuxy_core::program::program_name;

fn load_shipped_defaults(server: &common::ScratchServer) {
    let assets = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets");
    for conf in ["tmuxy.essentials.conf", "tmuxy.defaults.conf"] {
        server.tmux(&["source-file", &assets.join(conf).display().to_string()]);
    }
}

#[test]
fn automatic_rename_format_names_programs_and_falls_back_to_folder() {
    let server = common::ScratchServer::with_session("auto-rename-fmt", 80, 24);
    load_shipped_defaults(&server);

    let stored = server.tmux(&["show-options", "-gwqv", "automatic-rename-format"]);
    assert!(
        stored.starts_with("#{") && stored.ends_with('}'),
        "unexpected automatic-rename-format: {stored}"
    );

    // Substitute user options for the two pane variables so every edge case
    // (login shell `-zsh`, unreadable cwd `""`, `/`, version strings, commas)
    // is evaluated directly by real tmux without spawning dozens of binaries.
    let probe_fmt = stored
        .replace("pane_current_command", "@test_cmd")
        .replace("pane_current_path", "@test_path");

    let eval = |cmd: &str, path: &str| -> String {
        server.tmux(&["set-option", "-g", "@test_cmd", cmd]);
        server.tmux(&["set-option", "-g", "@test_path", path]);
        server.tmux(&["display-message", "-p", &probe_fmt])
    };

    // Every shell in `constants::SHELLS`, plain and login (`-shell`), uses the
    // folder name when cwd is known, `/` for root, and never returns "".
    for shell in SHELLS {
        let login = format!("-{shell}");
        assert_eq!(eval(shell, "/tmp/work"), "work", "shell={shell}");
        assert_eq!(eval(&login, "/tmp/work"), "work", "login={login}");
        assert_eq!(eval(shell, "/"), "/", "root cwd for shell={shell}");
        assert_eq!(
            eval(shell, "/tmp/0"),
            "0",
            "zero-named dir for shell={shell}"
        );
        assert_eq!(eval(shell, ""), shell, "empty cwd for shell={shell}");
    }

    // Empty command uses the directory, falling back to `/` or `shell` (never "").
    assert_eq!(eval("", "/tmp/work"), "work");
    assert_eq!(eval("", "/"), "/");
    assert_eq!(eval("", ""), "shell");

    // Non-shell programs name the tab after themselves, even when cwd is readable
    // or unreadable (`""`, e.g. root processes on macOS).
    for cmd in [
        "top",
        "nvim",
        "sleep",
        "htop",
        "python3.12",
        "5",
        "0",
        "1..2",
        "bashful",
        "mybash",
        "a,b",
    ] {
        assert_eq!(eval(cmd, "/tmp/work"), program_name(cmd), "cmd={cmd}");
        assert_eq!(eval(cmd, ""), program_name(cmd), "cmd={cmd} empty cwd");
    }

    // Dotted version numbers map to `claude`, matching `program::program_name`.
    for version in ["2.1.314", "0.9", "1.2.3.4"] {
        assert_eq!(program_name(version), "claude");
        assert_eq!(eval(version, "/tmp/work"), "claude", "version={version}");
        assert_eq!(eval(version, ""), "claude", "version={version} empty cwd");
    }

    // Commas in folder names survive intact.
    assert_eq!(eval("bash", "/tmp/a,b"), "a,b");

    // `CUSTOMIZE_TAB_FORMAT` (packages/tmuxy-ui/src/domain/commandHelpers.ts)
    // embeds `#{automatic-rename-format}` via `set-option -wF`.
    let customize_fmt =
        "##{?##{P:##{?##{==:##{@tmuxy-pane-widget},customize},1,}},Customize,#{automatic-rename-format}}";
    server.tmux(&[
        "set-option",
        "-wF",
        "automatic-rename-format",
        customize_fmt,
    ]);
    let wrapped = server.tmux(&["show-options", "-wqv", "automatic-rename-format"]);
    let wrapped_probe = wrapped
        .replace("pane_current_command", "@test_cmd")
        .replace("pane_current_path", "@test_path");

    let eval_wrapped = |cmd: &str, path: &str| -> String {
        server.tmux(&["set-option", "-g", "@test_cmd", cmd]);
        server.tmux(&["set-option", "-g", "@test_path", path]);
        server.tmux(&["display-message", "-p", &wrapped_probe])
    };

    server.tmux(&["set-option", "-p", "@tmuxy-pane-widget", "customize"]);
    assert_eq!(eval_wrapped("top", "/tmp/work"), "Customize");
    assert_eq!(eval_wrapped("bash", "/tmp/work"), "Customize");

    server.tmux(&["set-option", "-pu", "@tmuxy-pane-widget"]);
    assert_eq!(eval_wrapped("top", "/tmp/work"), "top");
    assert_eq!(eval_wrapped("2.1.314", "/tmp/work"), "claude");
    assert_eq!(eval_wrapped("bash", "/tmp/work"), "work");
    assert_eq!(eval_wrapped("zsh", "/"), "/");
    assert_eq!(eval_wrapped("", ""), "shell");
}

#[tokio::test]
async fn live_window_renames_to_program_and_back_to_folder() {
    let server = common::ScratchServer::with_session("auto-rename-live", 80, 24);
    load_shipped_defaults(&server);

    let work_dir = server.home.join("my-folder");
    std::fs::create_dir_all(&work_dir).unwrap();

    // Window 1: a shell in `my-folder` -> tab named `my-folder`.
    let win_work = server.tmux(&[
        "new-window",
        "-d",
        "-t",
        "work",
        "-c",
        work_dir.to_str().unwrap(),
        "-P",
        "-F",
        "#{window_id}",
        "exec bash --norc --noprofile",
    ]);
    // Window 2: a shell in `/` -> tab named `/` (never empty).
    let win_root = server.tmux(&[
        "new-window",
        "-d",
        "-t",
        "work",
        "-c",
        "/",
        "-P",
        "-F",
        "#{window_id}",
        "exec bash --norc --noprofile",
    ]);

    let window_name =
        |win: &str| server.tmux(&["display-message", "-p", "-t", win, "#{window_name}"]);
    let ceiling = Duration::from_secs(30);

    common::wait_until("work window to take folder name", ceiling, || async {
        window_name(&win_work) == "my-folder"
    })
    .await;
    common::wait_until("root window to be named /", ceiling, || async {
        window_name(&win_root) == "/"
    })
    .await;

    // Running a non-shell program renames the tab to that program.
    server.tmux(&["send-keys", "-t", &win_work, "-l", "--", "sleep 60"]);
    server.tmux(&["send-keys", "-t", &win_work, "Enter"]);
    common::wait_until("work window to rename to sleep", ceiling, || async {
        window_name(&win_work) == "sleep"
    })
    .await;

    // Stopping it returns the tab name to the shell's folder.
    server.tmux(&["send-keys", "-t", &win_work, "C-c"]);
    common::wait_until("work window to return to folder name", ceiling, || async {
        window_name(&win_work) == "my-folder"
    })
    .await;
}
