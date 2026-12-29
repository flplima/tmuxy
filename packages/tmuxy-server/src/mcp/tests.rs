use super::tmux::{parse_panes, parse_tabs, resolve_pane, PaneKind};
use super::tools::{
    find_on_screen, float_spec, kill_refusal, preview_path, screen_pattern, split_command,
    tab_command, trim_screen, FloatArgs, FloatPosition, SplitDirection, TabArgs,
};
use crate::request_guard::HostPolicy;
use crate::state::{api_routes, AppState};
use axum::{
    body::Body,
    http::{Request, StatusCode},
    Router,
};
use serde_json::{json, Value};
use std::sync::Arc;
use tmuxy_core::PaneId;
use tower::ServiceExt;

pub(super) fn app() -> Router {
    api_routes(HostPolicy::Loopback { allowed: vec![] }).with_state(Arc::new(AppState::default()))
}

/// A JSON-RPC message posted the way an MCP client posts it: no browser
/// headers, JSON in, either JSON or an event stream accepted back.
pub(super) fn rpc(path: &str, message: Value) -> Request<Body> {
    Request::post(path)
        .header("host", "127.0.0.1:9000")
        .header("content-type", "application/json")
        .header("accept", "application/json, text/event-stream")
        .body(Body::from(message.to_string()))
        .unwrap()
}

pub(super) async fn json_body(response: axum::response::Response) -> Value {
    let bytes = axum::body::to_bytes(response.into_body(), 1 << 20)
        .await
        .unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn the_handshake_agrees_on_a_revision_and_hands_out_a_session() {
    for (asked, agreed) in [
        ("2025-06-18", "2025-06-18"),
        ("2024-11-05", "2024-11-05"),
        ("2025-03-26", "2025-06-18"),
        ("1999-01-01", "2025-06-18"),
    ] {
        let response = app()
            .oneshot(rpc(
                "/mcp",
                json!({
                    "jsonrpc": "2.0", "id": 1, "method": "initialize",
                    "params": {
                        "protocolVersion": asked,
                        "capabilities": {},
                        "clientInfo": { "name": "claude-code", "version": "2" },
                    },
                }),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert!(response.headers().get("mcp-session-id").is_some());
        let body = json_body(response).await;
        assert_eq!(body["id"], 1);
        assert_eq!(body["result"]["protocolVersion"], agreed, "{asked}");
        assert_eq!(body["result"]["serverInfo"]["name"], "tmuxy");
        assert!(body["result"]["capabilities"]["tools"].is_object());
    }
}

/// The name a client gave at the handshake is the one its later requests are
/// asked under; an unknown session id is only named generically.
#[test]
fn a_client_is_known_by_its_session_id() {
    let clients = super::Clients::default();
    let id = clients.register("claude-code".into());
    assert_eq!(clients.name(&id).as_deref(), Some("claude-code"));
    assert_eq!(clients.name("not-a-session"), None);
    assert_ne!(clients.register("x".into()), id);
}

#[tokio::test]
async fn notifications_are_acknowledged_and_batches_refused() {
    let response = app()
        .oneshot(rpc(
            "/mcp",
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::ACCEPTED);

    let response = app()
        .oneshot(rpc(
            "/mcp",
            json!([{ "jsonrpc": "2.0", "id": 1, "method": "ping" }]),
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json_body(response).await["error"]["code"], -32600);

    let response = app()
        .oneshot(rpc(
            "/mcp",
            json!({ "jsonrpc": "2.0", "id": 7, "method": "resources/list" }),
        ))
        .await
        .unwrap();
    let body = json_body(response).await;
    assert_eq!(body["id"], 7);
    assert_eq!(body["error"]["code"], -32601);
}

async fn listed_tools(path: &str) -> Vec<String> {
    let response = app()
        .oneshot(rpc(
            path,
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        ))
        .await
        .unwrap();
    let body = json_body(response).await;
    body["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| {
            assert!(tool["inputSchema"]["type"] == "object", "{tool}");
            tool["name"].as_str().unwrap().to_string()
        })
        .collect()
}

/// `?read-only` gives an agent eyes without hands: the tools that change the
/// session are neither listed nor callable.
#[tokio::test]
async fn a_read_only_endpoint_offers_only_the_tools_that_change_nothing() {
    let all = listed_tools("/mcp").await;
    for tool in [
        "status",
        "pane_capture",
        "pane_send_keys",
        "pane_kill",
        "open_preview",
    ] {
        assert!(
            all.contains(&tool.to_string()),
            "{tool} missing from {all:?}"
        );
    }
    let read_only = listed_tools("/mcp?read-only").await;
    assert_eq!(
        read_only,
        [
            "status",
            "pane_list",
            "tab_list",
            "pane_capture",
            "pane_wait_for",
            "pane_methods"
        ]
    );
    assert_eq!(listed_tools("/mcp?read-only=0").await, all);
    // A misspelt one is an error, never the full list.
    for uri in ["/mcp?readonly", "/mcp?read_only=1", "/mcp?READ-ONLY"] {
        let list = json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/list" });
        let response = app().oneshot(rpc(uri, list)).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{uri}");
    }

    let response = app()
        .oneshot(rpc(
            "/mcp?read-only",
            json!({
                "jsonrpc": "2.0", "id": 3, "method": "tools/call",
                "params": { "name": "pane_kill", "arguments": { "pane": "%1" } },
            }),
        ))
        .await
        .unwrap();
    let body = json_body(response).await;
    assert_eq!(body["error"]["code"], -32602, "{body}");
}

#[tokio::test]
async fn a_bad_session_name_is_refused_before_anything_runs() {
    let response = app()
        .oneshot(rpc(
            "/mcp?session=a%0Akill-server",
            json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" }),
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

/// What a client follows an agent by: the state the pane declares, empty
/// when it declares none, and its folder whole, a tab in it included.
#[test]
fn panes_are_read_with_their_state_and_folder_intact() {
    let listing = "%1\t@1\t80\t24\t1\t\t\tzsh\t\tbuild\t\t\t\t/home/me\n\
                   %2\t@1\t80\t24\t0\t\tworking\tclaude\tlogs\t\t\t\t\t/home/me/with\ta tab\n\
                   %9\t@4\t60\t15\t0\tfloat\t\tbash\t\t\t\t\t\t/\n\
                   %3\t@5\t30\t50\t0\tsidebar-left\t\ttree\t\t\t\t\t\t/\n\
                   %5\t@6\t160\t48\t0\thidden\t\thtop\t\t\t\t\t\t/\n\
                   garbage line\n";
    let panes = parse_panes(listing);
    assert_eq!(panes.len(), 5);
    assert!(panes[0].active);
    assert_eq!(panes[0].title, "build");
    assert_eq!(panes[0].state, "");
    assert_eq!(panes[0].cwd, "/home/me");
    assert_eq!(panes[1].label, "logs");
    assert_eq!(panes[1].command, "claude");
    assert_eq!(panes[1].state, "working");
    assert_eq!(panes[1].cwd, "/home/me/with\ta tab");
    assert_eq!(panes[2].kind, PaneKind::Float);
    assert_eq!(panes[3].kind, PaneKind::Sidebar);
    assert_eq!(panes[4].kind, PaneKind::Hidden);
    let row = serde_json::to_value(&panes[1]).unwrap();
    assert_eq!(row["state"], "working");
    assert_eq!(row["cwd"], "/home/me/with\ta tab");
}

#[test]
fn tabs_leave_out_floats_and_sidebars() {
    let listing = "@1\t0\t1\t2\t\tmain\n@4\t1\t0\t1\tfloat\tfloat\n@5\t2\t0\t1\tsidebar-left\ttree\n@6\t3\t0\t1\t\tname\twith tab\n";
    let tabs = parse_tabs(listing);
    let ids: Vec<&str> = tabs.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, ["@1", "@6"]);
    assert!(tabs[0].active);
    assert_eq!(tabs[1].name, "name\twith tab");
}

#[test]
fn a_target_is_an_id_a_label_or_a_title_and_never_a_guess() {
    let panes = parse_panes(
        "%1\t@1\t80\t24\t0\t\t\tzsh\t\tbuild\t\t\t\t/\n\
         %2\t@1\t80\t24\t1\t\t\tnpm\tlogs\tbuild\t\t\t\t/\n\
         %3\t@2\t80\t24\t0\t\t\tnpm\tdup\t\t\t\t\t/\n\
         %4\t@2\t80\t24\t0\t\t\tnpm\tdup\t\t\t\t\t/\n",
    );
    let id = |t: Option<&str>| resolve_pane(panes.clone(), t).map(|p| p.id.to_string());
    assert_eq!(id(None).unwrap(), "%2", "no target is the focused pane");
    assert_eq!(id(Some("%3")).unwrap(), "%3");
    assert_eq!(id(Some("logs")).unwrap(), "%2", "a label wins over a title");
    assert!(id(Some("%7")).is_err(), "a pane of another session");
    assert!(id(Some("dup")).unwrap_err().error.contains("2 panes"));
    assert!(id(Some("nothing")).is_err());
    // Two panes titled `build`, one of them labelled otherwise: the title
    // alone names two, which is ambiguous.
    assert!(id(Some("build")).is_err());
}

#[test]
fn a_split_or_a_tab_leaves_the_users_focus_where_it_is() {
    let pane = PaneId::parse("%4").unwrap();
    let split = split_command(&pane, "/w", SplitDirection::Down, Some("htop; rm -rf x"));
    assert!(split.starts_with("splitw -v -d -t %4 "), "{split}");
    // The command is the operand, after `--`: one that starts with a dash
    // is not read as splitw's flags.
    assert!(split.ends_with(" -- 'htop; rm -rf x'"), "{split}");

    let tab = tab_command(
        "work",
        &pane,
        "/w",
        &TabArgs {
            name: Some("it's".into()),
            command: None,
        },
    );
    assert!(
        tab.contains("breakp -d -t '=work:' -n 'it'\\''s' -P"),
        "{tab}"
    );
    assert!(tab.ends_with("select-pane -t '%4'"), "{tab}");
    // `new-window` crashes tmux 3.5a with control mode attached.
    assert!(!tab.contains("new-window") && !tab.contains("neww"));
}

/// tmux expands `-c '#{pane_current_path}'` for the session's focused pane,
/// whatever pane `-t` names: a split, a tab and a float start in their
/// pane's own folder, given as text.
#[test]
fn a_split_a_tab_and_a_float_start_in_their_panes_own_folder() {
    let pane = PaneId::parse("%4").unwrap();
    let folder = "/w/a#Sb";
    let split = split_command(&pane, folder, SplitDirection::Right, None);
    assert!(split.contains(" -c '/w/a##Sb' "), "{split}");
    let args = TabArgs {
        name: None,
        command: None,
    };
    let tab = tab_command("work", &pane, folder, &args);
    assert!(tab.contains(" -c '/w/a##Sb'"), "{tab}");
    let spot = tmuxy_core::float::Spot {
        window: "@4".into(),
        session_id: "$1".into(),
        rows: 40,
        free_index: 7,
    };
    let float = float_spec(&pane, folder, &spot, &FloatArgs::default(), None).argv();
    assert!(
        float.windows(2).any(|w| w == ["-c", "/w/a##Sb"]),
        "{float:?}"
    );
}

/// The float is `tmuxy_core::float`'s one list, as control mode reads it:
/// split from the anchor, broken out at the free index, sized by its drawer's
/// default, and the command reaching bash as one word, a `#` and a quote in
/// it as typed.
#[test]
fn a_float_is_the_cores_one_list_with_the_command_as_one_word() {
    let pane = PaneId::parse("%2").unwrap();
    let spot = tmuxy_core::float::Spot {
        window: "@4".into(),
        session_id: "$1".into(),
        rows: 40,
        free_index: 7,
    };
    let line = float_spec(
        &pane,
        "/w",
        &spot,
        &FloatArgs {
            position: FloatPosition::Right,
            ..FloatArgs::default()
        },
        Some(tmuxy_core::argv::shell_line(&[
            "bash",
            "-c",
            "echo '#{pane_id}' # it's",
        ])),
    )
    .control_line();
    assert!(
        line.starts_with(
            r##"split-window -t %2 -c /w -P -F "#{pane_id}" -- "bash -c 'echo '\\''#{pane_id}'\\'' # it'\\''s'" ; break-pane -d -n float -t "\$1:7""##
        ),
        "{line}"
    );
    assert!(line.contains(r##"@tmuxy-float-drawer right"##), "{line}");
    assert!(line.contains(r##"@tmuxy-float-width 60"##), "{line}");
    assert!(!line.contains("@tmuxy-float-height"), "{line}");
    assert!(
        line.ends_with(
            r##"; select-pane -t %2 ; display-message -p -t "\$1:7" "#{pane_id} #{window_id}""##
        ),
        "{line}"
    );
    assert!(!line.contains("run-shell"), "{line}");
}

#[test]
fn only_an_absolute_markdown_or_html_file_is_previewed() {
    let dir = std::env::temp_dir().join(format!("tmuxy-mcp-preview-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let page = dir.join("notes.md");
    std::fs::write(&page, "# hi").unwrap();
    let script = dir.join("run.sh");
    std::fs::write(&script, "true").unwrap();

    assert!(preview_path(page.to_str().unwrap()).is_ok());
    assert!(preview_path("notes.md").is_err(), "relative");
    assert!(
        preview_path(script.to_str().unwrap()).is_err(),
        "not a page"
    );
    assert!(preview_path(dir.join("gone.md").to_str().unwrap()).is_err());
    #[cfg(unix)]
    {
        let link = dir.join("link.md");
        let _ = std::fs::remove_file(&link);
        std::os::unix::fs::symlink(&page, &link).unwrap();
        assert!(preview_path(link.to_str().unwrap()).is_err(), "symlink");
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A screen is lines: `^done$` finds the line that says `done`, wherever it
/// is, and the answer names the line the match is on.
#[test]
fn a_wait_pattern_is_anchored_at_each_line() {
    let screen = "$ echo 'done'\ndone\n$ make\nerror: 3 failed";
    let anchored = screen_pattern("^done$").unwrap();
    assert_eq!(find_on_screen(&anchored, screen), Some(("done", "done")));
    let inner = screen_pattern(r"\d+ failed").unwrap();
    assert_eq!(
        find_on_screen(&inner, screen),
        Some(("3 failed", "error: 3 failed"))
    );
    assert_eq!(
        find_on_screen(&screen_pattern("^nope").unwrap(), screen),
        None
    );
    assert!(screen_pattern("(unclosed").is_err());
}

#[test]
fn a_screen_loses_its_trailing_blanks_only() {
    assert_eq!(trim_screen("  a  \n\nb \n\n   \n"), "  a\n\nb");
    assert_eq!(trim_screen("\n\n"), "");
}

/// `pane_kill` refuses what the app asks about before a close: a pane that
/// says it is working or waiting, or holds a question; `force` and
/// `@tmuxy-confirm-close off` close it anyway (`pane_kill` skips the check
/// for `force`, so only the setting reaches this).
#[test]
fn a_kill_is_refused_while_the_pane_is_busy() {
    use base64::Engine as _;
    let listing = "%2\t@1\t80\t24\t0\t\tworking\tclaude\t\t\t\t\t\t/\n\
                   %3\t@1\t80\t24\t0\t\tidle\tzsh\t\t\t\t\t\t/\n";
    let panes = parse_panes(listing);
    let (working, idle) = (&panes[0], &panes[1]);
    let question = base64::engine::general_purpose::STANDARD
        .encode(json!({ "token": "t", "kind": "question" }).to_string());
    let offer = base64::engine::general_purpose::STANDARD
        .encode(json!({ "token": "t", "kind": "offer", "command": "make" }).to_string());

    let refused = kill_refusal(working, "", "", &[]).expect("a working pane is refused");
    assert!(
        refused.starts_with("%2 (claude) says it is working"),
        "{refused}"
    );
    assert!(refused.contains("force"), "{refused}");
    assert!(kill_refusal(idle, "on", &question, &[]).is_some());
    assert_eq!(kill_refusal(idle, "", &offer, &[]), None);
    assert_eq!(kill_refusal(idle, "", "", &[]), None);
    assert_eq!(kill_refusal(working, "off", "", &[]), None);
}

/// A plugin's `pane.close` guard objecting refuses the kill as a busy pane
/// does; both at once are named in one refusal.
#[test]
fn a_kill_is_refused_while_a_plugin_objects() {
    let listing = "%2\t@1\t80\t24\t0\t\tworking\tclaude\t\t\t\t\t\t/\n\
                   %3\t@1\t80\t24\t0\t\tidle\tzsh\t\t\t\t\t\t/\n";
    let panes = parse_panes(listing);
    let (working, idle) = (&panes[0], &panes[1]);
    let objections = [tmuxy_core::plugins::guards::Objection {
        plugin: "git-guard".into(),
        guard: "unpushed".into(),
        message: "2 unpushed commits".into(),
    }];

    let refused = kill_refusal(idle, "", "", &objections).expect("an objection refuses");
    assert_eq!(
        refused,
        "a plugin objects to closing %3 (zsh): 2 unpushed commits [git-guard:unpushed]. \
         Pass force to close it anyway"
    );
    let both = kill_refusal(working, "", "", &objections).expect("both refuse");
    assert!(
        both.starts_with("%2 (claude) says it is working: closing it would end it. "),
        "{both}"
    );
    assert!(
        both.contains("2 unpushed commits [git-guard:unpushed]"),
        "{both}"
    );
    assert_eq!(kill_refusal(idle, "off", "", &objections), None);
}

/// Every tool declares `additionalProperties: false` and refuses unknown
/// arguments with JSON-RPC `-32602` before touching tmux, so a typo like
/// `target` or `timeout` never silently falls back to the focused pane or
/// default timeout.
#[tokio::test]
async fn unknown_tool_arguments_are_refused_as_invalid_params() {
    let response = app()
        .oneshot(rpc(
            "/mcp",
            json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }),
        ))
        .await
        .unwrap();
    let listed = json_body(response).await;
    let tools = listed["result"]["tools"].as_array().unwrap();
    assert!(!tools.is_empty());
    for tool in tools {
        let name = tool["name"].as_str().unwrap();
        assert_eq!(
            tool["inputSchema"]["additionalProperties"],
            json!(false),
            "{name} schema must forbid additionalProperties"
        );
    }

    let cases = [
        ("status", json!({ "extra": 1 })),
        ("tab_list", json!({ "extra": 1 })),
        ("pane_list", json!({ "window": "@1" })),
        ("pane_capture", json!({ "target": "%57" })),
        ("pane_wait_for", json!({ "pattern": "ready", "timeout": 1 })),
        ("pane_split", json!({ "target": "%1" })),
        (
            "pane_send_keys",
            json!({ "pane": "%1", "keys": ["hi"], "timeout": 1 }),
        ),
        ("pane_float", json!({ "cmd": "htop" })),
        ("tab_create", json!({ "title": "work" })),
        ("open_preview", json!({ "file": "/tmp/a.md" })),
        ("pane_kill", json!({ "pane": "%1", "hard": true })),
        ("pane_methods", json!({ "pane": "%1", "all": true })),
        (
            "pane_call",
            json!({ "pane": "%1", "method": "x", "arg": 1 }),
        ),
    ];
    let listed_names: Vec<&str> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(
        cases.len(),
        listed_names.len(),
        "every tool must have an unknown-field case"
    );

    for (name, arguments) in cases {
        let response = app()
            .oneshot(rpc(
                "/mcp",
                json!({
                    "jsonrpc": "2.0", "id": 9, "method": "tools/call",
                    "params": { "name": name, "arguments": arguments },
                }),
            ))
            .await
            .unwrap();
        let body = json_body(response).await;
        assert_eq!(body["error"]["code"], -32602, "{name}: {body}");
        assert!(
            body["error"]["message"]
                .as_str()
                .unwrap_or("")
                .contains("unknown field"),
            "{name}: {body}"
        );
    }
}
