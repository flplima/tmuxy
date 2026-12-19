//! Contract tests for the `tmuxy-verbs` binary: clap errors under `--json`,
//! help program names and exit codes. Runs the binary directly with no tmux.

#![cfg(feature = "native")]
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::process::{Command, Output};

fn verbs(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_tmuxy-verbs"))
        .args(args)
        .output()
        .unwrap()
}

#[test]
fn clap_parse_errors_with_json_emit_contract_failure_and_exit_2() {
    for args in [
        &["session", "restore", "--json"][..],
        &["session", "forget", "--json"],
        &["plugin", "new", "--json"],
        &["group", "bogus", "--json"],
    ] {
        let out = verbs(args);
        let stdout = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        assert_eq!(out.status.code(), Some(2), "{args:?}: stderr={stderr}");
        assert!(
            stderr.is_empty(),
            "{args:?}: expected empty stderr, got {stderr:?}"
        );
        let parsed: serde_json::Value = serde_json::from_str(&stdout)
            .unwrap_or_else(|e| panic!("{args:?}: stdout not JSON ({e}): {stdout:?}"));
        assert_eq!(parsed["ok"], false, "{args:?}: {parsed}");
        assert_eq!(parsed["code"], 2, "{args:?}: {parsed}");
        assert!(
            parsed["error"].as_str().is_some_and(|s| !s.is_empty()),
            "{args:?}: {parsed}"
        );
    }

    // --help still prints help and exits 0 even alongside --json.
    let help = verbs(&["session", "restore", "--help", "--json"]);
    assert_eq!(help.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&help.stdout).contains("Usage:"));
}

#[test]
fn help_names_tmuxy_command_not_internal_binary() {
    for (args, expected_usage) in [
        (&["trace", "--help"][..], "Usage: tmuxy trace "),
        (&["keymap", "--help"], "Usage: tmuxy keymap "),
        (&["preset", "--help"], "Usage: tmuxy preset "),
        (&["preset", "list", "--help"], "Usage: tmuxy preset list "),
        (&["ui", "--help"], "Usage: tmuxy ui "),
        (&["ui", "show", "--help"], "Usage: tmuxy ui show "),
        (&["plugin", "new", "--help"], "Usage: tmuxy plugin new "),
        (&["session", "save", "--help"], "Usage: tmuxy session save "),
        (&["group", "--help"], "Usage: tmuxy pane group "),
        (&["group", "add", "--help"], "Usage: tmuxy pane group add "),
    ] {
        let out = verbs(args);
        let stdout = String::from_utf8_lossy(&out.stdout);
        assert_eq!(out.status.code(), Some(0), "{args:?}");
        assert!(
            stdout.contains(expected_usage),
            "{args:?}: expected {expected_usage:?} in:\n{stdout}"
        );
        assert!(
            !stdout.contains("tmuxy-verbs") && !stdout.contains("tmuxy-server"),
            "{args:?}: internal binary name leaked in:\n{stdout}"
        );
    }
}

#[test]
fn plugin_new_bad_name_exits_2_with_json() {
    let out = verbs(&["plugin", "new", "bad name", "--json"]);
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert_eq!(out.status.code(), Some(2), "stdout={stdout}");
    let parsed: serde_json::Value = serde_json::from_str(&stdout).unwrap();
    assert_eq!(parsed["ok"], false);
    assert_eq!(parsed["code"], 2);
}

#[cfg(unix)]
#[test]
fn session_save_exit_codes_follow_contract() {
    use std::os::unix::fs::PermissionsExt;

    let dir = std::env::temp_dir().join(format!("tmuxy-save-contract-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let fake_tmux = dir.join("fake-tmux");
    std::fs::write(
        &fake_tmux,
        "#!/bin/sh\necho \"$FAKE_TMUX_ERR\" >&2\nexit 1\n",
    )
    .unwrap();
    std::fs::set_permissions(&fake_tmux, std::fs::Permissions::from_mode(0o755)).unwrap();

    let run = |args: &[&str], err: &str| {
        Command::new(env!("CARGO_BIN_EXE_tmuxy-verbs"))
            .args(args)
            .env("TMUX_BIN", &fake_tmux)
            .env("TMUX_SOCKET", "contract-test")
            .env("FAKE_TMUX_ERR", err)
            .output()
            .unwrap()
    };

    let bad = run(&["session", "save", "bad:name", "--json"], "");
    assert_eq!(bad.status.code(), Some(2));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&bad.stdout).unwrap()["code"],
        2
    );

    let missing = run(
        &["session", "save", "missing", "--json"],
        "can't find session: missing",
    );
    assert_eq!(missing.status.code(), Some(3));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&missing.stdout).unwrap()["code"],
        3
    );

    let no_server = run(
        &["session", "save", "missing", "--json"],
        "no server running on /tmp/tmux-1000/contract-test",
    );
    assert_eq!(no_server.status.code(), Some(4));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&no_server.stdout).unwrap()["code"],
        4
    );

    let _ = std::fs::remove_dir_all(&dir);
}
