//! `tmuxy ui actions`, `context` and `run` against a real tmux: what an item
//! can name, the context keys tmux knows for a pane, and the request `run`
//! leaves for the attached app (`@tmuxy-focus-request`, which the client
//! reads through its subscription and runs).
//!
//! Needs a `tmux` binary; the socket name is unique per process, and no
//! control-mode client is attached.

// A test starts its own processes: clippy.toml's spawn ban holds for what
// ships.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::process::Output;

use base64::Engine;

#[path = "../../tmuxy-core/tests/common/scratch.rs"]
mod scratch;
#[path = "common/verb.rs"]
mod verb;
use verb::{stderr, stdout, verb_in};

struct Server(scratch::ScratchServer);

impl Server {
    fn start(name: &str) -> Self {
        Self(scratch::ScratchServer::with_session(
            &format!("ui-run-{name}"),
            100,
            30,
        ))
    }

    fn pane(&self) -> String {
        self.0
            .tmux(&["display-message", "-p", "-t", "work:0", "#{pane_id}"])
    }

    fn verb(&self, args: &[&str]) -> Output {
        verb_in(&self.0.home, &self.0.socket, Some(&self.pane()), args)
    }

    fn json(&self, args: &[&str]) -> serde_json::Value {
        let out = self.verb(args);
        assert_eq!(out.status.code(), Some(0), "{args:?}: {}", stderr(&out));
        serde_json::from_str(&stdout(&out)).unwrap()
    }
}

#[test]
fn ui_actions_lists_every_action_with_its_title_key_and_source() {
    let s = Server::start("actions");
    let actions = s.json(&["ui", "actions", "--json"]);
    let overview = actions
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == "core.overview.toggle")
        .unwrap();
    assert_eq!(overview["source"], "core");
    assert!(overview["title"].as_str().unwrap().len() > 3, "{overview}");
    let text = stdout(&s.verb(&["ui", "actions"]));
    assert!(
        text.lines()
            .any(|l| l.starts_with("core.pane.split-right ") && l.contains("Split Pane Right")),
        "{text}"
    );
}

#[test]
fn ui_context_prints_what_tmux_knows_of_a_pane() {
    let s = Server::start("context");
    let pane = s.pane();
    let keys = s.json(&["ui", "context", "--pane", &pane, "--json"]);
    assert_eq!(keys["session.name"], "work");
    assert_eq!(keys["tab.panes"], "1");
    assert_eq!(keys["tab.active"], "true");
    assert_eq!(keys["pane.zoomed"], "false");
    assert!(keys["pane.command"].as_str().is_some_and(|c| !c.is_empty()));
    assert!(["linux", "macos", "windows"].contains(&keys["platform"].as_str().unwrap()));
    let text = stdout(&s.verb(&["ui", "context"]));
    assert!(text.contains("session.name"), "{text}");
}

#[test]
fn ui_run_leaves_the_request_for_the_app_and_names_an_unknown_action() {
    let s = Server::start("run");
    let pane = s.pane();
    let out = s.verb(&[
        "ui",
        "run",
        "core.layout.select",
        "--pane",
        &pane,
        "layout=tiled",
    ]);
    assert_eq!(out.status.code(), Some(0), "{}", stderr(&out));
    let value =
        s.0.tmux(&["show-options", "-v", "-t", "work", "@tmuxy-focus-request"]);
    let encoded = value.trim().strip_prefix("run:").unwrap();
    assert!(!encoded.contains(','));
    let request: serde_json::Value = serde_json::from_slice(
        &base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(encoded)
            .unwrap(),
    )
    .unwrap();
    assert_eq!(request["action"], "core.layout.select");
    assert_eq!(request["paneId"], pane.as_str());
    assert_eq!(request["args"], serde_json::json!({ "layout": "tiled" }));

    let unknown = s.verb(&["ui", "run", "core.overview.toggel", "--json"]);
    assert_eq!(unknown.status.code(), Some(3));
    assert!(
        stdout(&unknown).contains("did you mean `core.overview.toggle`"),
        "{}",
        stdout(&unknown)
    );
    let bad = s.verb(&["ui", "run", "core.font.bigger", "nokey"]);
    assert_eq!(bad.status.code(), Some(2), "{}", stderr(&bad));
}
