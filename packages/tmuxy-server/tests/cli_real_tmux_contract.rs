//! Real-tmux CLI contract suite: runs the real `packages/tmuxy-cli/bin/tmuxy-cli`
//! script end-to-end against a real private tmux server (`ScratchServer`) and
//! the built `tmuxy-server` binary (`TMUXY_SERVER_BIN`, `TMUXY_SERVER_SUBCOMMAND=""`),
//! exercising every bash and Rust verb family.

// Integration tests spawn child processes and assert directly.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "common/cli_contract.rs"]
mod cli_contract;

use cli_contract::{
    assert_failure_json, assert_ok_json, assert_valid_json, parse_single_json, CliEnv,
};

#[test]
fn no_server_commands_exit_4_with_one_json_object() {
    let env = CliEnv::without_server("nosrv");

    // `info --json` succeeds without a running server and reports serverRunning:false.
    let info = env.cli(&["info", "--json"]);
    let info_json = assert_valid_json(&info, "info --json (no server)");
    assert_eq!(info_json["inside"], false, "{info_json}");
    assert_eq!(info_json["serverRunning"], false, "{info_json}");

    // Install a minimal plugin with an action and a pane.close guard so both
    // `plugin action` and `plugin guard` actually query tmux instead of
    // short-circuiting on an empty registry.
    env.install_probe_plugin();

    let cases: &[&[&str]] = &[
        &["pane", "list", "--json"],
        &["pane", "split", "--json"],
        &["pane", "capture", "--json"],
        &["pane", "kill", "--json"],
        &["pane", "kill", "%0", "--json"],
        &["pane", "run", "--json", "--", "true"],
        &["pane", "wait", "%0", "--json"],
        &["pane", "select", "-R", "--json"],
        &["pane", "resize", "-R", "5", "--json"],
        &["pane", "zoom", "--json"],
        &["pane", "break", "--json"],
        &["pane", "swap", "%0", "%1", "--json"],
        &["pane", "send", "-t", "%0", "hi", "--json"],
        &["pane", "paste", "-t", "%0", "hi", "--json"],
        &["pane", "queue", "-t", "%0", "--json"],
        &["pane", "float", "--json"],
        &["pane", "group", "gc", "--json"],
        &["pane", "group", "add", "--json"],
        &["tab", "list", "--json"],
        &["tab", "create", "--json"],
        &["tab", "kill", "--json"],
        &["tab", "select", "@0", "--json"],
        &["tab", "next", "--json"],
        &["tab", "prev", "--json"],
        &["tab", "layout", "tiled", "--json"],
        &["tab", "rename", "renamed", "--json"],
        &["session", "new", "s", "--json"],
        &["session", "kill", "s", "--json"],
        &["session", "rename", "s", "t", "--json"],
        &["session", "save", "s", "--json"],
        &["session", "restore", "s", "--json"],
        &["nav", "right", "--json"],
        &["run", "--json", "list-sessions"],
        &["plugin", "action", "probe:go", "--pane", "%0", "--json"],
        &["plugin", "guard", "pane.close", "%0", "--json"],
        &["ui", "context", "--pane", "%0", "--json"],
    ];

    for argv in cases {
        let label = argv.join(" ");
        let out = env.cli(argv);
        assert_failure_json(&out, 4, &label);
    }
}

#[test]
fn gone_targets_exit_3_with_one_json_object() {
    let env = CliEnv::with_server("gone");
    env.install_probe_plugin();
    let pane = env.initial_pane();

    let cases: Vec<Vec<&str>> = vec![
        vec!["pane", "capture", "-t", "%99999", "--json"],
        vec!["pane", "capture", "%99999", "--json"],
        vec!["pane", "kill", "%99999", "--json"],
        vec!["pane", "select", "%99999", "--json"],
        vec!["pane", "wait", "%99999", "--json"],
        vec!["pane", "swap", &pane, "%99999", "--json"],
        vec!["pane", "send", "-t", "%99999", "hi", "--json"],
        vec!["pane", "paste", "-t", "%99999", "hi", "--json"],
        vec!["pane", "queue", "-t", "%99999", "--json"],
        vec!["pane", "report", "-t", "%99999", "--json"],
        vec!["pane", "capture", "-t", "no-such-label", "--json"],
        vec!["pane", "kill", "no-such-label", "--json"],
        vec!["pane", "select", "no-such-label", "--json"],
        vec!["pane", "wait", "no-such-label", "--json"],
        vec!["pane", "report", "-t", "no-such-label", "--json"],
        vec!["pane", "group", "add", "%99999", "--json"],
        vec!["pane", "group", "close", "%99999", "--json"],
        vec!["pane", "group", "switch", "%99999", "--json"],
        vec!["pane", "group", "next", "%99999", "--json"],
        vec!["pane", "group", "prev", "%99999", "--json"],
        vec!["pane", "group", "move", "%99999", "0", "--json"],
        vec!["pane", "group", "join", "%99999", &pane, "--json"],
        vec!["pane", "group", "leave", "%99999", "--json"],
        vec!["pane", "group", "all", "%99999", "--json"],
        vec!["pane", "group", "ungroup", "%99999", "--json"],
        vec!["tab", "kill", "@99999", "--json"],
        vec!["tab", "select", "@99999", "--json"],
        vec!["tab", "select", "no-such-tab", "--json"],
        vec!["tab", "kill", "no-such-tab", "--json"],
        vec!["session", "kill", "no-such-session", "--json"],
        vec!["session", "rename", "no-such-session", "new-name", "--json"],
        vec!["session", "save", "no-such-session", "--json"],
        vec!["ui", "context", "--pane", "%99999", "--json"],
        vec!["plugin", "action", "fake:go", "--pane", &pane, "--json"],
        vec!["plugin", "action", "probe:go", "--pane", "%99999", "--json"],
        vec!["plugin", "guard", "pane.close", "%99999", "--json"],
    ];

    for argv in &cases {
        let label = argv.join(" ");
        let out = env.cli(argv);
        assert_failure_json(&out, 3, &label);
    }
}

#[test]
fn bad_command_lines_exit_2_with_one_json_object() {
    let env = CliEnv::with_server("usage");

    let cases: &[&[&str]] = &[
        &["bogus-command", "--json"],
        &["info", "--bogus", "--json"],
        &["pane", "split", "--bogus", "--json"],
        &["pane", "capture", "--format", "bogus", "--json"],
        &[
            "pane",
            "run",
            "--label",
            "build.log",
            "--json",
            "--",
            "true",
        ],
        &["pane", "run", "--json"],
        &["pane", "wait", "--json"],
        &["pane", "wait", "%0", "--for", "1h30m", "--json"],
        &["pane", "zoom", "%99999", "--json"],
        &["pane", "break", "%99999", "--json"],
        &["pane", "queue", "-t", "--json"],
        &["pane", "paste", "-t", "--json"],
        &["pane", "float", "--width", "--json"],
        &["pane", "group", "bogus", "--json"],
        &["tab", "rename", "--json"],
        &["tab", "rename", "one", "two", "--json"],
        &["tab", "select", "--json"],
        &["tab", "layout", "bogus", "--json"],
        &["session", "kill", "--json"],
        &["session", "rename", "--json"],
        &["session", "restore", "--json"],
        &["session", "forget", "--json"],
        &["nav", "bogus", "--json"],
        &["run", "--json"],
        &["run", "--bogus", "--json"],
        &["config", "bogus", "--json"],
        &["plugin", "new", "bad name", "--json"],
        &["plugin", "guard", "bogus.event", "%0", "--json"],
        &["ui", "bogus", "--json"],
        &["widget", "bogus", "--json"],
        &["widget", "preview", "--bogus", "--json"],
        &["cleanup", "--bogus", "--json"],
    ];

    for argv in cases {
        let label = argv.join(" ");
        let out = env.cli(argv);
        assert_failure_json(&out, 2, &label);
    }
}

#[test]
fn refused_mutations_and_happy_path_pane_tab_session_round_trips() {
    let env = CliEnv::with_server("happy");
    let initial_pane = env.initial_pane();

    // Refused `run` mutations exit 1 with JSON.
    let refused_keys = env.cli(&["run", "--json", "--", "send-keys", "-t", "%0", "hi"]);
    let rk = assert_failure_json(&refused_keys, 1, "run send-keys refused");
    assert!(
        rk["error"].as_str().unwrap().contains("send-keys"),
        "expected refusal to name send-keys: {rk}"
    );
    let refused_resize = env.cli(&["run", "--json", "--", "resize-window", "-x", "80"]);
    let rr = assert_failure_json(&refused_resize, 1, "run resize-window refused");
    assert!(
        rr["error"].as_str().unwrap().contains("resize-window"),
        "expected refusal to name resize-window: {rr}"
    );

    // Allowed `run` with leading `--` reaches tmux cleanly.
    let listed = env.cli(&[
        "run",
        "--json",
        "--",
        "list-sessions",
        "-F",
        "#{session_name}",
    ]);
    let listed_json = assert_ok_json(&listed, "run -- list-sessions");
    assert!(
        listed_json["stdout"]
            .as_str()
            .unwrap_or("")
            .lines()
            .any(|l| l == "work"),
        "{listed_json}"
    );

    // `info --json` reports serverRunning: true.
    let info = env.cli(&["info", "--json"]);
    let info_json = assert_valid_json(&info, "info --json (running)");
    assert_eq!(info_json["serverRunning"], true, "{info_json}");

    // Pane lifecycle: list -> split -> capture -> kill.
    let plist = assert_valid_json(&env.cli(&["pane", "list", "--json"]), "pane list");
    assert!(plist.as_array().is_some_and(|a| !a.is_empty()), "{plist}");

    let split = assert_ok_json(&env.cli(&["pane", "split", "--json"]), "pane split");
    let new_pane = split["paneId"].as_str().unwrap().to_string();
    assert!(
        new_pane.starts_with('%') && new_pane != initial_pane,
        "{split}"
    );

    let cap = assert_valid_json(
        &env.cli(&["pane", "capture", "-t", &new_pane, "--json"]),
        "pane capture",
    );
    assert_eq!(cap["paneId"], new_pane, "{cap}");
    assert_eq!(cap["format"], "text", "{cap}");
    assert!(cap["content"].is_string(), "{cap}");

    let killed = assert_ok_json(
        &env.cli(&["pane", "kill", &new_pane, "--json"]),
        "pane kill",
    );
    assert_eq!(killed["paneId"], new_pane, "{killed}");

    // `pane run --wait`: exit 0 on true (including with --label), exit 1 with
    // error+code+status on false.
    let ok_run = assert_ok_json(
        &env.cli(&[
            "pane", "run", "--wait", "--label", "quick", "--json", "--", "true",
        ]),
        "pane run --wait --label quick true",
    );
    assert_eq!(ok_run["status"], 0, "{ok_run}");
    assert!(ok_run["paneId"]
        .as_str()
        .is_some_and(|p| p.starts_with('%')));

    let fail_run = env.cli(&["pane", "run", "--wait", "--json", "--", "false"]);
    let fail_json = assert_failure_json(&fail_run, 1, "pane run --wait false");
    assert_eq!(fail_json["status"], 1, "{fail_json}");
    assert!(fail_json["paneId"]
        .as_str()
        .is_some_and(|p| p.starts_with('%')));

    // Label containing a backslash resolves cleanly on real tmux.
    let bs_run = assert_ok_json(
        &env.cli(&[
            "pane",
            "run",
            "--label",
            r"a\b",
            "--focus=false",
            "--json",
            "--",
            "sleep",
            "60",
        ]),
        "pane run --label backslash",
    );
    let bs_pane = bs_run["paneId"].as_str().unwrap().to_string();
    let bs_cap = assert_valid_json(
        &env.cli(&["pane", "capture", "-t", r"a\b", "--json"]),
        "pane capture backslash label",
    );
    assert_eq!(bs_cap["paneId"], bs_pane, "{bs_cap}");
    assert_ok_json(
        &env.cli(&["pane", "kill", r"a\b", "--json"]),
        "pane kill backslash label",
    );

    // Non-UTF-8 locale (`LC_ALL=C`) still yields valid JSON lists.
    let c_locale = &[("LC_ALL", "C"), ("LANG", "C")];
    let c_panes = assert_valid_json(
        &env.cli_with_env(&["pane", "list", "--json"], c_locale),
        "pane list LC_ALL=C",
    );
    assert!(
        c_panes.as_array().is_some_and(|a| !a.is_empty()),
        "{c_panes}"
    );
    let c_tabs = assert_valid_json(
        &env.cli_with_env(&["tab", "list", "--json"], c_locale),
        "tab list LC_ALL=C",
    );
    assert!(c_tabs.as_array().is_some_and(|a| !a.is_empty()), "{c_tabs}");

    // Tab lifecycle: create -> list -> select -> rename -> kill.
    let tab = assert_ok_json(
        &env.cli(&["tab", "create", "real-tab", "--json"]),
        "tab create",
    );
    let tab_id = tab["tabId"].as_str().unwrap().to_string();
    assert!(tab_id.starts_with('@'), "{tab}");

    let tlist = assert_valid_json(&env.cli(&["tab", "list", "--json"]), "tab list");
    assert!(
        tlist.as_array().is_some_and(|rows| rows
            .iter()
            .any(|r| r["id"] == tab_id && r["name"] == "real-tab")),
        "{tlist}"
    );

    let tsel = assert_ok_json(
        &env.cli(&["tab", "select", "real-tab", "--json"]),
        "tab select real-tab",
    );
    assert_eq!(tsel["tabId"], tab_id, "{tsel}");

    let tren = assert_ok_json(
        &env.cli(&["tab", "rename", "renamed-tab", "--json"]),
        "tab rename",
    );
    assert_eq!(tren["name"], "renamed-tab", "{tren}");

    let tkill = assert_ok_json(&env.cli(&["tab", "kill", &tab_id, "--json"]), "tab kill");
    assert_eq!(tkill["tabId"], tab_id, "{tkill}");

    // Session lifecycle: new -> rename -> kill.
    let snew = assert_ok_json(
        &env.cli(&["session", "new", "real-s", "--json", "--", "sleep", "60"]),
        "session new",
    );
    assert_eq!(snew["session"], "real-s", "{snew}");

    let sren = assert_ok_json(
        &env.cli(&["session", "rename", "real-s", "real-s2", "--json"]),
        "session rename",
    );
    assert_eq!(sren["session"], "real-s2", "{sren}");

    let skill = assert_ok_json(
        &env.cli(&["session", "kill", "real-s2", "--json"]),
        "session kill",
    );
    assert_eq!(skill["session"], "real-s2", "{skill}");
}

#[test]
fn happy_path_cleanup_config_ui_plugin_widget_nav_and_pane_group() {
    let env = CliEnv::with_server("misc");
    let pane = env.initial_pane();

    // `nav` round-trip.
    let nav = assert_ok_json(&env.cli(&["nav", "prev", "--json"]), "nav prev");
    assert_eq!(nav["direction"], "prev", "{nav}");

    // `cleanup --json` (both --dry-run and real run).
    let dry = assert_ok_json(
        &env.cli(&["cleanup", "--dry-run", "--json"]),
        "cleanup --dry-run",
    );
    assert_eq!(dry["dryRun"], true, "{dry}");
    assert!(dry["pids"].is_array(), "{dry}");
    let clean = assert_ok_json(&env.cli(&["cleanup", "--json"]), "cleanup");
    assert_eq!(clean["dryRun"], false, "{clean}");
    assert!(clean["pids"].is_array(), "{clean}");

    // `config paths` & `config check`.
    let paths = assert_valid_json(&env.cli(&["config", "paths", "--json"]), "config paths");
    assert!(paths.is_object() || paths.is_array(), "{paths}");
    let check = assert_valid_json(&env.cli(&["config", "check", "--json"]), "config check");
    assert!(check.is_object(), "{check}");

    // `ui actions`, `ui items`, `ui context`.
    let actions = assert_valid_json(&env.cli(&["ui", "actions", "--json"]), "ui actions");
    assert!(
        actions.as_array().is_some_and(|a| !a.is_empty()),
        "{actions}"
    );
    let items = assert_valid_json(&env.cli(&["ui", "items", "--json"]), "ui items");
    assert!(items.is_array(), "{items}");
    let ctx = assert_valid_json(
        &env.cli(&["ui", "context", "--pane", &pane, "--json"]),
        "ui context",
    );
    assert_eq!(ctx["session.name"], "work", "{ctx}");

    // `plugin list` & `plugin guard` (no guards installed -> ok:true).
    let plugins = assert_ok_json(&env.cli(&["plugin", "list", "--json"]), "plugin list");
    assert!(plugins["plugins"].is_array(), "{plugins}");
    let guard = assert_ok_json(
        &env.cli(&["plugin", "guard", "pane.close", &pane, "--json"]),
        "plugin guard (empty)",
    );
    assert_eq!(guard["objections"], serde_json::json!([]), "{guard}");

    // `widget preview` on a missing file honours the JSON failure contract.
    let wfail = env.cli(&["widget", "preview", "no-such-file.md", "--json"]);
    assert_failure_json(&wfail, 1, "widget preview missing file");

    // `pane float` command round-trip: success (0) and failure exit status (3).
    let float_ok = assert_ok_json(
        &env.cli(&["pane", "float", "--json", "--", "printf", "hi"]),
        "pane float printf hi",
    );
    assert_eq!(float_ok["stdout"], "hi", "{float_ok}");
    assert_eq!(float_ok["status"], 0, "{float_ok}");

    let float_fail = env.cli(&["pane", "float", "--json", "--", "sh", "-c", "exit 3"]);
    assert_eq!(float_fail.status.code(), Some(3));
    let float_fail_json = parse_single_json(&float_fail, "pane float exit 3");
    assert_eq!(float_fail_json["ok"], false, "{float_fail_json}");
    assert_eq!(float_fail_json["status"], 3, "{float_fail_json}");

    // `pane group` lifecycle: add -> next -> prev -> leave -> gc.
    assert_ok_json(
        &env.cli(&["pane", "group", "add", "--json"]),
        "pane group add",
    );
    assert_ok_json(
        &env.cli(&["pane", "group", "next", "--json"]),
        "pane group next",
    );
    assert_ok_json(
        &env.cli(&["pane", "group", "prev", "--json"]),
        "pane group prev",
    );
    assert_ok_json(
        &env.cli(&["pane", "group", "leave", "--json"]),
        "pane group leave",
    );
    assert_ok_json(
        &env.cli(&["pane", "group", "gc", "--json"]),
        "pane group gc",
    );
}
