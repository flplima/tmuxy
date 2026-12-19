//! Real-tmux cross-socket protection: when `$TMUX` names another server from
//! `TMUX_SOCKET`, `TMUX_PANE` is dropped with a stderr warning so neither bash
//! commands (`pane state`, `pane kill`) nor Rust verbs (`plugin action`) act on
//! a bystander pane that happens to have the same `%N` id on `TMUX_SOCKET`.

// Integration tests spawn child processes and assert directly.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::process::Command;

#[path = "common/cli_contract.rs"]
mod cli_contract;

use cli_contract::{assert_failure_json, assert_ok_json, stderr, CliEnv};

#[test]
fn mismatched_tmux_env_warns_and_never_modifies_or_kills_bystander_pane() {
    let env = CliEnv::with_server("cross-sock");
    let bystander = env.initial_pane();
    // Create a second active pane so target-less `pane kill` (running as from
    // outside any pane) targets the active pane, NOT the bystander pane `%0`.
    let active = env.tmux(&["split-window", "-t", "work:0", "-P", "-F", "#{pane_id}"]);
    assert_ne!(bystander, active);

    let foreign_tmux = "/tmp/tmux-1000/some-other-server,4242,0";
    let cross_env = [
        ("TMUX", foreign_tmux),
        ("TMUX_PANE", bystander.as_str()),
        ("TMUXY_CALLER_PANE", bystander.as_str()),
    ];

    // 1. `pane state working --json`: refuses to set state on the bystander,
    //    warns on stderr, and keeps stdout a single valid JSON object.
    let state_out = env.cli_with_env(&["pane", "state", "working", "--json"], &cross_env);
    assert_failure_json(&state_out, 1, "cross-socket pane state");
    let state_err = stderr(&state_out);
    assert!(
        state_err.contains(&format!("ignoring TMUX_PANE={bystander}")),
        "expected stderr warning, got: {state_err:?}"
    );
    assert!(
        state_err.contains(&format!("not of socket '{}'", env.socket)),
        "expected socket name in stderr, got: {state_err:?}"
    );
    let bystander_state = env.tmux(&[
        "show-options",
        "-pqv",
        "-t",
        &bystander,
        "@tmuxy-pane-state",
    ]);
    assert_eq!(
        bystander_state, "",
        "bystander pane {bystander} state must not be modified"
    );

    // 2. `pane kill --json`: drops TMUX_PANE=%0, warns on stderr, keeps stdout
    //    valid JSON, and leaves bystander pane %0 alive (kills the active pane
    //    instead, as from outside any pane).
    let kill_out = env.cli_with_env(&["pane", "kill", "--json"], &cross_env);
    let kill_json = assert_ok_json(&kill_out, "cross-socket pane kill");
    assert_eq!(kill_json["paneId"], active);
    let kill_err = stderr(&kill_out);
    assert!(
        kill_err.contains(&format!("ignoring TMUX_PANE={bystander}")),
        "expected stderr warning, got: {kill_err:?}"
    );
    let surviving_panes: Vec<String> = env
        .tmux(&["list-panes", "-a", "-F", "#{pane_id}"])
        .lines()
        .map(str::to_string)
        .collect();
    assert!(
        surviving_panes.contains(&bystander),
        "bystander pane {bystander} was killed; remaining: {surviving_panes:?}"
    );
    assert!(
        !surviving_panes.contains(&active),
        "expected active pane {active} to be closed; remaining: {surviving_panes:?}"
    );
}

#[test]
fn rust_plugin_action_drops_cross_socket_tmux_pane_with_warning() {
    let env = CliEnv::with_server("cross-rust");
    env.install_probe_plugin();
    let bystander = env.initial_pane();
    let home = env.home();

    // Invoke the Rust binary directly (bypassing the bash CLI) with a foreign
    // $TMUX and TMUX_PANE=<bystander>: `run_shell::caller_pane` must drop
    // TMUX_PANE, warn on stderr, and refuse with usage exit 2 instead of
    // opening the action on the bystander pane.
    let out = Command::new(env!("CARGO_BIN_EXE_tmuxy-server"))
        .args(["plugin", "action", "probe:go", "--json"])
        .env_remove("TMUX_BIN")
        .env("TMUX", "/tmp/tmux-1000/some-other-server,4242,0")
        .env("TMUX_PANE", &bystander)
        .env("TMUX_SOCKET", &env.socket)
        .env("TMUX_TMPDIR", &env.tmux_tmpdir)
        .env("HOME", home)
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_DATA_HOME", home.join("data"))
        .env("TMUXY_DATA_DIR", home.join("data"))
        .env("TMUXY_STATE_DIR", home.join("state"))
        .output()
        .expect("tmuxy-server runs");

    assert_failure_json(&out, 2, "cross-socket rust plugin action");
    let err = stderr(&out);
    assert!(
        err.contains(&format!("ignoring TMUX_PANE={bystander}")),
        "expected stderr warning from Rust caller_pane, got: {err:?}"
    );
    let panes = env.tmux(&["list-panes", "-a", "-F", "#{pane_id}"]);
    assert_eq!(
        panes, bystander,
        "plugin action must not have split the bystander pane"
    );
}
