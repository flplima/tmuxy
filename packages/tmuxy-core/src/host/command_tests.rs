use super::*;
use crate::host::ClientId;
use serde_json::json;

fn parse(v: serde_json::Value) -> ClientCommand {
    serde_json::from_value(v).expect("should parse")
}

#[test]
fn unit_variant_accepts_empty_args_object() {
    // The TS adapter sends `args: {}` for no-arg commands.
    for cmd_name in [
        "get_theme_settings",
        "get_themes_list",
        "list_git_worktrees",
        "greeting",
    ] {
        let body = serde_json::to_vec(&json!({ "cmd": cmd_name, "args": {} })).unwrap();
        ClientCommand::decode(&body)
            .unwrap_or_else(|e| panic!("'{cmd_name}' with empty args should decode: {e}"));
    }
}

#[test]
fn struct_variant_still_decodes_with_empty_args() {
    let body = serde_json::to_vec(&json!({ "cmd": "get_initial_state", "args": {} })).unwrap();
    match ClientCommand::decode(&body).expect("should decode") {
        ClientCommand::GetInitialState { cols, rows } => {
            assert_eq!(cols, None);
            assert_eq!(rows, None);
        }
        other => panic!("expected GetInitialState, got {other:?}"),
    }
}

#[test]
fn struct_variant_decodes_with_populated_args() {
    let body = serde_json::to_vec(&json!({ "cmd": "set_theme", "args": { "name": "solarized" } }))
        .unwrap();
    match ClientCommand::decode(&body).expect("should decode") {
        ClientCommand::SetTheme { name, mode } => {
            assert_eq!(name, "solarized");
            assert_eq!(mode, None);
        }
        other => panic!("expected SetTheme, got {other:?}"),
    }
}

#[test]
fn decode_rejects_genuinely_invalid_payload() {
    let body = serde_json::to_vec(&json!({ "cmd": "no_such_command" })).unwrap();
    assert!(ClientCommand::decode(&body).is_err());
}

#[test]
fn camel_case_paneid_rename_round_trips() {
    let cmd = parse(json!({
        "cmd": "get_scrollback_cells",
        "args": { "paneId": "%3" }
    }));
    match cmd {
        ClientCommand::GetScrollbackCells { pane_id, .. } => assert_eq!(pane_id, "%3"),
        other => panic!("expected GetScrollbackCells, got {:?}", other),
    }
}

#[test]
fn scrollback_defaults_to_the_last_two_hundred_rows() {
    let cmd = parse(json!({
        "cmd": "get_scrollback_cells",
        "args": { "paneId": "%0" }
    }));
    match cmd {
        ClientCommand::GetScrollbackCells { start, end, .. } => {
            assert_eq!(start, -200);
            assert_eq!(end, -1);
        }
        other => panic!("expected GetScrollbackCells, got {:?}", other),
    }
}

#[test]
fn only_web_links_are_openable() {
    assert!(is_openable_url("https://example.com/a?b=c"));
    assert!(is_openable_url("HTTP://EXAMPLE.COM"));
    assert!(is_openable_url("mailto:someone@example.com"));
    assert!(!is_openable_url("file:///etc/passwd"));
    assert!(!is_openable_url("javascript:alert(1)"));
    assert!(!is_openable_url("ssh://host"));
    assert!(!is_openable_url("https://example.com/\u{1b}[31m"));
    assert!(!is_openable_url(""));
    // What `cmd.exe` would read as its own syntax, were one in the way.
    assert!(is_openable_url("https://example.com/?a=1&b=2"));
    assert!(!is_openable_url("https://example.com/\"&calc.exe"));
    assert!(!is_openable_url("https://example.com/ x"));
    assert!(!is_openable_url("https://example.com/^|x"));
}

/// A host that does none of the host-only things, over a session with no
/// monitor.
struct Bare(std::sync::Arc<SessionRuntime>);

impl HostCtx for Bare {
    fn runtime(&self) -> &SessionRuntime {
        &self.0
    }

    fn client(&self) -> Option<ClientId> {
        None
    }

    fn switches_servers(&self) -> bool {
        false
    }

    async fn connect(&self, _target: crate::session::ConnectTarget) -> Result<(), CommandError> {
        Err(not_here("connecting to another server"))
    }

    async fn detach(&self) -> Result<(), CommandError> {
        Err(not_here("detaching"))
    }

    fn open_url(&self, _url: &str) -> Result<(), CommandError> {
        Err(not_here("opening a link"))
    }

    fn open_path(&self, _path: &std::path::Path) -> Result<(), CommandError> {
        Err(not_here("opening a file"))
    }
}

struct Nowhere;

impl super::super::Sink for Nowhere {
    fn emit(&self, _event: HostEvent) {}

    fn appearance(&self, _settings: &crate::theme::ThemeSettings) {}
}

fn bare() -> Bare {
    let runtime = SessionRuntime::new(
        super::super::RuntimeConfig {
            session: "s".to_string(),
            preview: std::sync::Arc::default(),
            preview_scope: "s".to_string(),
            restore: false,
        },
        std::sync::Arc::new(Nowhere),
    );
    runtime.set_down();
    Bare(runtime)
}

async fn answer(cmd: serde_json::Value) -> Result<Value, CommandError> {
    handle(ClientCommand::from_value(cmd).unwrap(), &bare()).await
}

/// A command that needs no monitor is answered without one, and one that
/// does is refused at once when none is coming.
#[tokio::test]
async fn a_host_answers_what_it_cannot_do_as_unavailable() {
    for cmd in ["detach_client", "list_servers", "open_trace_file"] {
        let err = answer(json!({ "cmd": cmd, "args": {} })).await.unwrap_err();
        assert_eq!(err.kind, crate::ErrorKind::Unavailable, "{cmd}: {err}");
    }
    let err = answer(json!({ "cmd": "connect_server", "args": { "id": "localhost" } }))
        .await
        .unwrap_err();
    assert_eq!(err.kind, crate::ErrorKind::Unavailable);

    assert!(answer(json!({ "cmd": "get_themes_list", "args": {} }))
        .await
        .unwrap()
        .is_array());
    let err = answer(json!({ "cmd": "query_tmux", "args": { "command": "list-panes" } }))
        .await
        .unwrap_err();
    assert_eq!(err.kind, crate::ErrorKind::Unavailable);
}

/// A desktop command rejects with `{ error, kind }`, the shape the web
/// server's `/commands` failures have.
#[tokio::test]
async fn a_refused_link_rejects_with_kind_forbidden() {
    let err = answer(json!({ "cmd": "open_url", "args": { "url": "file:///etc/passwd" } }))
        .await
        .unwrap_err();
    let json = serde_json::to_value(&err).unwrap();
    assert_eq!(json["kind"], "forbidden");
    assert!(json["error"]
        .as_str()
        .is_some_and(|e| e.starts_with("refusing to open")));
}

/// A host whose monitor says every pane shows `/tmp/not-a-page.html`, and
/// logs what it is sent.
async fn connected_to_a_plain_pane() -> (Bare, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
    let bare = bare();
    let (tx, mut rx) = tokio::sync::mpsc::channel(32);
    let log = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let seen = std::sync::Arc::clone(&log);
    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            if let crate::control_mode::MonitorCommand::RunCommandWithReply { command, reply } = cmd
            {
                seen.lock().unwrap().push(command);
                let _ = reply.send(crate::control_mode::CommandReply {
                    output: "preview\n/tmp/not-a-page.html\n\n/tmp/sock\n".to_string(),
                    error: None,
                });
            }
        }
    });
    bare.0.connected(tx).await;
    (bare, log)
}

#[tokio::test]
async fn a_page_method_is_listed_and_called_only_for_a_pane_that_shows_a_page_with_methods() {
    let (host, log) = connected_to_a_plain_pane().await;
    let ask = |cmd| async { handle(ClientCommand::from_value(cmd).unwrap(), &host).await };
    let listed = ask(json!({ "cmd": "pane_methods", "args": { "paneId": "%3" } })).await;
    assert_eq!(listed.unwrap(), json!([]));

    let called = json!({
        "cmd": "call_page_method",
        "args": { "paneId": "%3", "method": "rename", "args": "{}" },
    });
    let err = ask(called).await.unwrap_err();
    assert_eq!(err.kind, crate::ErrorKind::Forbidden, "{err}");
    assert!(
        log.lock()
            .unwrap()
            .iter()
            .all(|command| !command.contains("paste-buffer")),
        "a refused call types nothing: {:?}",
        log.lock().unwrap()
    );

    let big = "x".repeat(16 * 1024 + 1);
    let too_big = json!({
        "cmd": "call_page_method",
        "args": { "paneId": "%3", "method": "rename", "args": big },
    });
    let err = ask(too_big).await.unwrap_err();
    assert_eq!(err.kind, crate::ErrorKind::Invalid, "{err}");
}

#[tokio::test]
async fn a_pane_has_four_calls_in_flight_and_a_fifth_is_refused_at_once() {
    let (host, _) = connected_to_a_plain_pane().await;
    let pane = crate::PaneId::parse("%3").unwrap();
    let held: Vec<_> = (0..crate::preview::MAX_IN_FLIGHT)
        .map(|_| host.0.call_slots().enter(&pane).unwrap())
        .collect();
    let fifth = json!({
        "cmd": "call_page_method",
        "args": { "paneId": "%3", "method": "rename", "args": "{}" },
    });
    let err = handle(ClientCommand::from_value(fifth.clone()).unwrap(), &host)
        .await
        .unwrap_err();
    assert!(err.error.contains("too many calls waiting"), "{err}");
    drop(held);
    let err = handle(ClientCommand::from_value(fifth).unwrap(), &host)
        .await
        .unwrap_err();
    assert!(
        !err.error.contains("too many calls"),
        "a place is free again: {err}"
    );
}
