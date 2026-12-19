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
                "%2\t@4\t80\t24\t1\t\t\tbash\t\t\t/work\n"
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
