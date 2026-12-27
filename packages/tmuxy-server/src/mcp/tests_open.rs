//! The tools that open a float, run whole against a monitor that answers like
//! tmux: the list the endpoint builds itself has to reach tmux.

use super::tmux::Tmux;
use super::tools;
use super::Caller;
use crate::state::AppState;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tmuxy_core::control_mode::{CommandReply, MonitorCommand};
use tmuxy_core::session::SessionName;

/// A session with one tab pane, `%2` in `@4` of `$1`, in which a float opens
/// as `%9`; every command that reached the monitor is logged.
fn fake_monitor() -> (Tmux, Caller, Arc<Mutex<Vec<String>>>) {
    let (tx, mut rx) = tokio::sync::mpsc::channel(32);
    let log = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&log);
    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            let MonitorCommand::RunCommandWithReply { command, reply } = cmd else {
                continue;
            };
            seen.lock().unwrap().push(command.clone());
            let output = if command.starts_with("list-panes") {
                "%2\t@4\t80\t24\t1\t\t\tbash\t\t\t\t\t\t/work\n"
            } else if command.starts_with("display-message") {
                "%2 @4 $1 24\n"
            } else if command.starts_with("list-windows") {
                "1\n"
            } else if command.starts_with("split-window") {
                "%9\n%9 @10\n"
            } else {
                ""
            };
            let _ = reply.send(CommandReply {
                output: output.into(),
                error: None,
            });
        }
    });
    let state = Arc::new(AppState::default());
    let session = SessionName::parse("s").unwrap();
    let caller = Caller {
        session: session.clone(),
        read_only: false,
        name: None,
    };
    (Tmux::with_channel(&state, &session, tx), caller, log)
}

/// The float's list sizes its window with a `resize-window`, which the
/// router refuses from a client: the endpoint's own float still opens, and
/// the whole list reaches tmux.
async fn opens_a_float(tool: &str, arguments: Value) {
    let (tmux, caller, log) = fake_monitor();
    let answer = tools::run(tool, &tmux, &caller, &arguments).await;
    assert_eq!(answer.unwrap(), json!({ "paneId": "%9" }), "{tool}");
    let log = log.lock().unwrap();
    let float = log
        .iter()
        .find(|c| c.starts_with("split-window"))
        .expect("the float's list reached tmux");
    assert!(float.contains("resize-window"), "{float}");
    assert!(float.contains("break-pane -d -n float"), "{float}");
}

#[tokio::test]
async fn an_mcp_float_opens_though_its_list_resizes_its_window() {
    opens_a_float("pane_float", json!({ "position": "right" })).await;
    opens_a_float("pane_float", json!({ "command": "htop" })).await;
}

#[tokio::test]
async fn an_mcp_preview_opens_in_a_float() {
    let dir = std::env::temp_dir().join(format!("tmuxy-mcp-preview-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("notes.md");
    std::fs::write(&file, "# notes\n").unwrap();
    opens_a_float(
        "open_preview",
        json!({ "path": file.display().to_string(), "position": "left" }),
    )
    .await;
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A fake monitor with a focused pane in `/work/focused` and a non-focused
/// anchor tab pane `%5` in `/work/an#Schor;`: tests that MCP `pane_split`,
/// `tab_create`, and `pane_float` read and pass the anchor pane's literal
/// directory rather than `#{pane_current_path}` (which tmux would expand
/// against the focused pane).
fn fake_monitor_non_focused_anchor(
    panes_listing: &'static str,
) -> (Tmux, Caller, Arc<Mutex<Vec<String>>>) {
    let (tx, mut rx) = tokio::sync::mpsc::channel(32);
    let log = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&log);
    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            let MonitorCommand::RunCommandWithReply { command, reply } = cmd else {
                continue;
            };
            seen.lock().unwrap().push(command.clone());
            let output = if command.starts_with("list-panes") {
                panes_listing
            } else if command.starts_with("display-message") {
                "%5 @2 $1 24\n"
            } else if command.starts_with("list-windows") {
                "1\n2\n"
            } else if command.starts_with("splitw") && command.contains("breakp") {
                "@11\n"
            } else if command.starts_with("splitw") {
                "%11\n"
            } else if command.starts_with("split-window") {
                "%12\n%12 @12\n"
            } else {
                ""
            };
            let _ = reply.send(CommandReply {
                output: output.into(),
                error: None,
            });
        }
    });
    let state = Arc::new(AppState::default());
    let session = SessionName::parse("s").unwrap();
    let caller = Caller {
        session: session.clone(),
        read_only: false,
        name: None,
    };
    (Tmux::with_channel(&state, &session, tx), caller, log)
}

#[tokio::test]
async fn mcp_split_tab_and_float_use_non_focused_anchor_literal_start_dir() {
    // Focused pane %2 in /work/focused; non-focused anchor pane %5 in /work/an#Schor;.
    let two_tabs = "%2\t@1\t80\t24\t1\t\t\tbash\t\t\t\t\t\t/work/focused\n\
                    %5\t@2\t80\t24\t0\t\t\tbash\t\t\t\t\t\t/work/an#Schor;\n";
    let (tmux, caller, log) = fake_monitor_non_focused_anchor(two_tabs);
    let split = tools::run("pane_split", &tmux, &caller, &json!({ "pane": "%5" }))
        .await
        .unwrap();
    assert_eq!(split, json!({ "paneId": "%11" }));
    let split_cmd = log
        .lock()
        .unwrap()
        .iter()
        .find(|c| c.starts_with("splitw "))
        .cloned()
        .unwrap();
    assert!(
        split_cmd.contains("-t %5 -c '/work/an##Schor;'"),
        "{split_cmd}"
    );
    assert!(!split_cmd.contains("pane_current_path"), "{split_cmd}");

    // Focused pane %2 is a float in /work/focused; anchor tab pane %5 is
    // non-focused in /work/an#Schor;. Both tab_create and pane_float must
    // anchor on %5 and pass its literal path.
    let float_focused = "%2\t@9\t60\t15\t1\tfloat\t\tbash\t\t\t\t\t\t/work/focused\n\
                         %5\t@2\t80\t24\t0\t\t\tbash\t\t\t\t\t\t/work/an#Schor;\n";
    let (tmux, caller, log) = fake_monitor_non_focused_anchor(float_focused);
    let tab = tools::run("tab_create", &tmux, &caller, &json!({}))
        .await
        .unwrap();
    assert_eq!(tab, json!({ "tabId": "@11" }));
    let tab_cmd = log
        .lock()
        .unwrap()
        .iter()
        .find(|c| c.starts_with("splitw -f "))
        .cloned()
        .unwrap();
    assert!(
        tab_cmd.contains("-t '%5' -c '/work/an##Schor;'"),
        "{tab_cmd}"
    );
    assert!(!tab_cmd.contains("pane_current_path"), "{tab_cmd}");

    let (tmux, caller, log) = fake_monitor_non_focused_anchor(float_focused);
    let float = tools::run("pane_float", &tmux, &caller, &json!({}))
        .await
        .unwrap();
    assert_eq!(float, json!({ "paneId": "%12" }));
    let float_cmd = log
        .lock()
        .unwrap()
        .iter()
        .find(|c| c.starts_with("split-window "))
        .cloned()
        .unwrap();
    assert!(
        float_cmd.contains("-t %5 -c \"/work/an##Schor;\""),
        "{float_cmd}"
    );
    assert!(!float_cmd.contains("pane_current_path"), "{float_cmd}");
}

/// Every property advertised in a tool's schema is accepted by its parser, so
/// `deny_unknown_fields` never rejects a documented argument.
#[test]
fn every_schema_property_is_accepted_by_its_tool_parser() {
    for tool in tools::listed(false) {
        let name = tool["name"].as_str().unwrap();
        let props = tool["inputSchema"]["properties"].as_object().unwrap();
        let mut full = serde_json::Map::new();
        for (key, spec) in props {
            let sample = if let Some(first) = spec["enum"].as_array().and_then(|a| a.first()) {
                first.clone()
            } else {
                match spec["type"].as_str().unwrap() {
                    "string" => json!("sample"),
                    "integer" => json!(1),
                    "boolean" => json!(true),
                    "array" => json!(["Enter"]),
                    "object" => json!({ "name": "sample" }),
                    other => panic!("unexpected type {other} on {name}.{key}"),
                }
            };
            full.insert(key.clone(), sample);
        }
        assert!(
            tools::parse(name, &Value::Object(full)).is_ok(),
            "{name} rejected its own schema properties"
        );
    }
}
