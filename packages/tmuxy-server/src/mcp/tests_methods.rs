//! `pane_methods` and `pane_call`: which mode lists them, what a call
//! answers, and each refusal. The runner and the helper are tested in
//! tmuxy-core; here is the endpoint around them.

use super::tmux::Tmux;
use super::tools;
use super::Caller;
use crate::state::AppState;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tmuxy_core::control_mode::{CommandReply, MonitorCommand};
use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::lockfile::{Entry, Lockfile};
use tmuxy_core::session::SessionName;

const MANIFEST: &str = r#"
[plugin]
api = 1
name = "boards"
version = "0.1.0"

[[methods]]
page = "pages/board.html"
name = "rename"
title = "Rename"
args = { name = "string" }
command = ["bin/rename"]

[[methods]]
page = "pages/board.html"
name = "fail"
command = ["bin/fail"]

[[methods]]
page = "pages/board.html"
name = "where"
command = ["bin/where"]
"#;

struct Fixture {
    base: PathBuf,
    layout: Layout,
    page: String,
    /// A page no plugin declares methods for.
    plain: String,
}

impl Fixture {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!(
            "tmuxy-mcp-methods-{}-{}",
            std::process::id(),
            tmuxy_core::random::token()
        ));
        let dir = base.join("plugin");
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        std::fs::create_dir_all(dir.join("pages")).unwrap();
        std::fs::write(dir.join("pages/board.html"), "<p>board</p>").unwrap();
        std::fs::write(dir.join(tmuxy_core::plugins::MANIFEST_FILE), MANIFEST).unwrap();
        for (name, body) in [
            ("rename", "cat > \"$(dirname \"$0\")/../ran\"; echo done"),
            ("fail", "echo no >&2; exit 3"),
            ("where", "echo \"source=${TMUXY_PAGE_SOURCE-unset}\""),
        ] {
            let path = dir.join("bin").join(name);
            std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let layout = Layout {
            config: base.join("config"),
            data: base.join("data"),
            state: base.join("state"),
            home: base.clone(),
        };
        let mut lock = Lockfile::default();
        lock.upsert(Entry::from_path("boards", &dir));
        lock.save(&layout).unwrap();
        let page = dir.join("pages/board.html").display().to_string();
        let plain = base.join("plain.html");
        std::fs::write(&plain, "<p>plain</p>").unwrap();
        Self {
            base,
            layout,
            page,
            plain: plain.display().to_string(),
        }
    }

    fn ran(&self) -> PathBuf {
        self.base.join("plugin/ran")
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

/// A monitor with pane `%3` (labelled `board`) showing `page`, logging what
/// reaches it.
fn monitor(fixture: &Fixture, page: &str) -> (Tmux, Caller, Arc<Mutex<Vec<String>>>) {
    monitor_opened(fixture, page, "")
}

/// [`monitor`], for a page a plugin's opener opened `source` in.
fn monitor_opened(
    fixture: &Fixture,
    page: &str,
    source: &str,
) -> (Tmux, Caller, Arc<Mutex<Vec<String>>>) {
    let (tx, mut rx) = tokio::sync::mpsc::channel(32);
    let log = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&log);
    let facts = format!("preview\t{page}\t\t{source}\t/tmp/tmux-1000/mcp-test\n");
    let row =
        format!("%3\t@1\t80\t24\t1\t\t\tpreview\tboard\t\tpreview\t{page}\t{source}\t/work\n");
    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            let MonitorCommand::RunCommandWithReply { command, reply } = cmd else {
                continue;
            };
            seen.lock().unwrap().push(command.clone());
            let output = if command.starts_with("list-panes") {
                row.clone()
            } else if command.starts_with("display-message -p -t %3 \"#{@tmuxy-pane-widget}") {
                facts.clone()
            } else {
                String::new()
            };
            let _ = reply.send(CommandReply {
                output,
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
    let tmux = Tmux::with_channel(&state, &session, tx).with_layout(fixture.layout.clone());
    (tmux, caller, log)
}

async fn run(tmux: &Tmux, caller: &Caller, tool: &str, args: Value) -> Result<Value, String> {
    tools::run(tool, tmux, caller, &args)
        .await
        .map_err(|e| e.error)
}

fn nudged(log: &Mutex<Vec<String>>) -> usize {
    log.lock()
        .unwrap()
        .iter()
        .filter(|c| c.contains("tmuxy-nudge-3"))
        .count()
}

#[test]
fn the_list_is_a_read_and_the_call_changes_something() {
    let find = |name: &str, read_only: bool| tools::find(name, read_only).map(|t| t.changes);
    assert_eq!(find("pane_methods", false), Some(false));
    assert_eq!(find("pane_methods", true), Some(false));
    assert_eq!(find("pane_call", false), Some(true));
    assert_eq!(find("pane_call", true), None, "hidden when read-only");
    let hidden: Vec<String> = tools::listed(true)
        .iter()
        .map(|t| t["name"].as_str().unwrap().to_string())
        .collect();
    assert!(hidden.contains(&"pane_methods".to_string()));
    assert!(!hidden.contains(&"pane_call".to_string()));
}

#[tokio::test]
async fn a_pages_methods_are_listed_by_label_and_a_plain_pane_has_none() {
    let fixture = Fixture::new();
    let (tmux, caller, log) = monitor(&fixture, &fixture.page);
    let listed = run(&tmux, &caller, "pane_methods", json!({ "pane": "board" }))
        .await
        .unwrap();
    assert_eq!(listed["paneId"], "%3");
    assert_eq!(listed["methods"][0]["name"], "rename");
    assert_eq!(
        listed["methods"][0]["args"],
        json!([{ "name": "name", "type": "string", "optional": false }])
    );
    assert_eq!(listed["methods"][1]["name"], "fail");
    assert_eq!(nudged(&log), 0, "a list nudges nothing");

    let (tmux, caller, _) = monitor(&fixture, &fixture.plain);
    let none = run(&tmux, &caller, "pane_methods", json!({ "pane": "%3" }))
        .await
        .unwrap();
    assert_eq!(none["methods"], json!([]));
}

#[tokio::test]
async fn a_call_gets_the_file_an_opener_opened_and_a_listing_names_it() {
    let fixture = Fixture::new();
    let (tmux, caller, _) = monitor_opened(&fixture, &fixture.page, "/data/rows.csv");
    let call = json!({ "pane": "%3", "method": "where" });
    let answer = run(&tmux, &caller, "pane_call", call.clone())
        .await
        .unwrap();
    assert_eq!(answer["output"], "source=/data/rows.csv\n");
    let listed = run(&tmux, &caller, "pane_list", json!({})).await.unwrap();
    assert_eq!(listed["panes"][0]["source"], "/data/rows.csv");

    let (tmux, caller, _) = monitor(&fixture, &fixture.page);
    let answer = run(&tmux, &caller, "pane_call", call).await.unwrap();
    assert_eq!(answer["output"], "source=unset\n");
    let listed = run(&tmux, &caller, "pane_list", json!({})).await.unwrap();
    assert!(listed["panes"][0].get("source").is_none());
}

#[tokio::test]
async fn a_call_answers_with_status_and_output_and_the_page_is_nudged() {
    let fixture = Fixture::new();
    let (tmux, caller, log) = monitor(&fixture, &fixture.page);
    let answer = run(
        &tmux,
        &caller,
        "pane_call",
        json!({ "pane": "%3", "method": "rename", "args": { "name": "x" }, "timeout_seconds": 30 }),
    )
    .await
    .unwrap();
    assert_eq!(answer["status"], 0);
    assert_eq!(answer["output"], "done\n");
    assert_eq!(
        std::fs::read_to_string(fixture.ran()).unwrap().trim(),
        r#"{"name":"x"}"#
    );
    assert_eq!(nudged(&log), 1);

    let failed = run(
        &tmux,
        &caller,
        "pane_call",
        json!({ "pane": "%3", "method": "fail" }),
    )
    .await
    .unwrap();
    assert_eq!(
        (failed["status"].as_i64(), failed["stderr"].as_str()),
        (Some(3), Some("no\n"))
    );
    assert_eq!(
        nudged(&log),
        2,
        "a command that ran and failed still nudges"
    );
}

#[tokio::test]
async fn each_refusal_is_a_tool_error_in_the_runners_words_and_runs_nothing() {
    let fixture = Fixture::new();
    let (tmux, caller, log) = monitor(&fixture, &fixture.page);
    let refused = |args: Value| {
        let (tmux, caller) = (&tmux, &caller);
        async move { run(tmux, caller, "pane_call", args).await.unwrap_err() }
    };
    let unknown = refused(json!({ "pane": "%3", "method": "nope" })).await;
    assert!(
        unknown.contains("no method \"nope\"") && unknown.contains("rename, fail"),
        "{unknown}"
    );
    let missing = refused(json!({ "pane": "%3", "method": "rename" })).await;
    assert!(missing.contains("missing argument name"), "{missing}");
    let wrong = refused(json!({ "pane": "%3", "method": "rename", "args": { "name": 4 } })).await;
    assert!(wrong.contains("argument name is not a string"), "{wrong}");
    let not_object = refused(json!({ "pane": "%3", "method": "rename", "args": [1] })).await;
    assert!(not_object.contains("one JSON object"), "{not_object}");
    let big = "x".repeat(70 * 1024);
    let too_big =
        refused(json!({ "pane": "%3", "method": "rename", "args": { "name": big } })).await;
    assert!(too_big.contains("limit is 65536"), "{too_big}");
    let no_pane = refused(json!({ "pane": "%9", "method": "rename" })).await;
    assert!(no_pane.contains("no pane %9"), "{no_pane}");

    let (tmux, caller, other) = monitor(&fixture, &fixture.plain);
    let not_a_page = run(
        &tmux,
        &caller,
        "pane_call",
        json!({ "pane": "%3", "method": "rename" }),
    )
    .await
    .unwrap_err();
    assert!(
        not_a_page.contains("no installed plugin declares methods"),
        "{not_a_page}"
    );
    assert!(!fixture.ran().exists());
    assert_eq!(nudged(&log) + nudged(&other), 0);
}
