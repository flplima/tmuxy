//! Real-tmux `LC_ALL=C LANG=C` integration tests: outside a UTF-8 locale
//! (cron, systemd, `docker exec`), tmux rewrites every tab in `-F` output to
//! `_` unless the client passes `-u`. Every CLI command (bash and Rust verbs)
//! must produce valid JSON, find live panes, avoid the hidden stash session,
//! and succeed with exit 0 under `LC_ALL=C LANG=C`.

#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "common/cli_contract.rs"]
mod cli_contract;

use cli_contract::{assert_ok_json, assert_valid_json, stdout, CliEnv};

const NON_UTF8_LOCALE: &[(&str, &str)] = &[
    ("LC_ALL", "C"),
    ("LANG", "C"),
    ("LC_CTYPE", "C"),
    ("LANGUAGE", ""),
];

fn assert_clean_id(id: &str, prefix: char, label: &str) {
    assert!(
        id.starts_with(prefix) && !id.contains('_'),
        "[{label}] corrupted tmux id: {id:?}"
    );
}

#[test]
fn tab_and_pane_list_stay_valid_json_without_stash_under_lc_all_c() {
    let env = CliEnv::with_server("lc-list");
    let pane = env.initial_pane();
    // Add the hidden stash session so broken tab-split pane resolution would
    // fall into `__tmuxy_stash` (as happened without `-u`).
    env.tmux(&["new-session", "-d", "-s", "__tmuxy_stash"]);

    let tabs = assert_valid_json(
        &env.cli_with_env(&["tab", "list", "--json"], NON_UTF8_LOCALE),
        "tab list --json under LC_ALL=C",
    );
    let tab_arr = tabs.as_array().expect("tab list is a JSON array");
    assert_eq!(tab_arr.len(), 1, "expected only work session tab: {tabs}");
    assert_clean_id(tab_arr[0]["id"].as_str().unwrap(), '@', "tab list id");
    assert_ne!(tab_arr[0]["name"].as_str(), Some("__tmuxy_stash"), "{tabs}");
    assert!(tab_arr[0]["index"].is_number(), "{tabs}");
    assert!(tab_arr[0]["panes"].as_u64().unwrap_or(0) >= 1, "{tabs}");

    let panes = assert_valid_json(
        &env.cli_with_env(&["pane", "list", "--json"], NON_UTF8_LOCALE),
        "pane list --json under LC_ALL=C",
    );
    let pane_arr = panes.as_array().expect("pane list is a JSON array");
    assert!(
        pane_arr.iter().any(|p| p["id"].as_str() == Some(&pane)),
        "live pane {pane} missing under LC_ALL=C: {panes}"
    );
    for entry in pane_arr {
        assert_clean_id(entry["id"].as_str().unwrap(), '%', "pane list id");
    }
}

#[test]
fn capture_run_agent_wait_and_info_succeed_under_lc_all_c() {
    let env = CliEnv::with_server("lc-ops");
    let pane = env.initial_pane();
    env.tmux(&["set-option", "-p", "-t", &pane, "@tmuxy-pane-state", "idle"]);

    let info = assert_valid_json(
        &env.cli_with_env(&["info", "--json"], NON_UTF8_LOCALE),
        "info --json under LC_ALL=C",
    );
    assert_eq!(info["serverRunning"], true, "{info}");

    let capture = env.cli_with_env(&["pane", "capture", &pane], NON_UTF8_LOCALE);
    assert_eq!(
        capture.status.code(),
        Some(0),
        "pane capture failed: {:?}",
        String::from_utf8_lossy(&capture.stderr)
    );

    let run = env.cli_with_env(
        &["pane", "run", "--wait", "--", "echo", "ok"],
        NON_UTF8_LOCALE,
    );
    assert_eq!(
        run.status.code(),
        Some(0),
        "pane run --wait failed: stdout={:?} stderr={:?}",
        stdout(&run),
        String::from_utf8_lossy(&run.stderr)
    );
    assert_clean_id(stdout(&run).trim(), '%', "pane run paneId");

    let run_json = assert_ok_json(
        &env.cli_with_env(
            &["pane", "run", "--wait", "--json", "--", "echo", "ok"],
            NON_UTF8_LOCALE,
        ),
        "pane run --wait --json under LC_ALL=C",
    );
    assert_eq!(run_json["status"], 0, "{run_json}");

    let waited = assert_ok_json(
        &env.cli_with_env(
            &["agent", "wait", &pane, "--now", "--json"],
            NON_UTF8_LOCALE,
        ),
        "agent wait --now --json under LC_ALL=C",
    );
    assert_eq!(waited["panes"][0]["paneId"], pane, "{waited}");
    assert_eq!(waited["panes"][0]["state"], "idle", "{waited}");
}

#[test]
fn run_shell_mutations_keep_utf8_under_lc_all_c() {
    let env = CliEnv::with_server("lc-mut");
    // Ensure the tmux server's own environment also lacks a UTF-8 locale so
    // inner tmux clients spawned by `run-shell` must pass `-u`.
    env.tmux(&["set-environment", "-g", "LC_ALL", "C"]);
    env.tmux(&["set-environment", "-g", "LANG", "C"]);

    let split = assert_ok_json(
        &env.cli_with_env(&["pane", "split", "--json"], NON_UTF8_LOCALE),
        "pane split --json under LC_ALL=C",
    );
    let split_id = split["paneId"].as_str().expect("paneId string");
    assert_clean_id(split_id, '%', "pane split paneId");

    let grouped = assert_ok_json(
        &env.cli_with_env(
            &["pane", "group", "add", split_id, "--json"],
            NON_UTF8_LOCALE,
        ),
        "pane group add --json under LC_ALL=C",
    );
    assert_eq!(grouped["ok"], true, "{grouped}");
}
