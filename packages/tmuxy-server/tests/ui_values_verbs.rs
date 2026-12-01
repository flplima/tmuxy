//! `tmuxy ui set` and `tmuxy ui explain`, as the CLI runs them: they write
//! and read the pushed values file and the runs the host recorded, so no
//! tmux is involved.

// A test starts its own processes: clippy.toml's spawn ban holds for what
// ships.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::process::Output;

#[path = "common/verb.rs"]
mod verb;
use verb::{stderr, stdout, verb_in};

struct Home(std::path::PathBuf);

impl Home {
    fn new(name: &str) -> Self {
        let home =
            std::env::temp_dir().join(format!("tmuxy-ui-values-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(home.join("config/tmuxy")).unwrap();
        std::fs::write(home.join("config/tmuxy/ui.toml"), UI_TOML).unwrap();
        Self(home)
    }

    fn verb(&self, args: &[&str]) -> Output {
        verb_in(&self.0, "tmuxy-ui-values-unused", None, args)
    }

    fn pushed(&self) -> serde_json::Value {
        let text = std::fs::read_to_string(self.0.join("state/ui-values.json")).unwrap();
        serde_json::from_str(&text).unwrap()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const UI_TOML: &str = r##"
[areas."status.right"]
add = ["user.build", "user.battery", "user.cmd"]

[items."user.build"]
kind = "text"

[items."user.battery"]
kind = "exec"
exec = ["./battery.sh"]

[items."user.cmd"]
kind = "text"
text = "#{pane_current_command}"

[items."user.button"]
kind = "action"
action = "core.tab.new"
"##;

#[test]
fn ui_set_stores_a_value_every_app_reads_and_clear_forgets_it() {
    let home = Home::new("set");
    let out = home.verb(&[
        "ui",
        "set",
        "user.build",
        "--text",
        "green",
        "--tooltip",
        "main",
        "--class",
        "ok",
        "--percentage",
        "40",
    ]);
    assert_eq!(out.status.code(), Some(0), "{}", stderr(&out));
    assert_eq!(
        home.pushed()["user.build"],
        serde_json::json!({ "text": "green", "tooltip": "main", "class": "ok", "percentage": 40 })
    );

    let cleared = home.verb(&["ui", "set", "user.build", "--clear", "--json"]);
    assert_eq!(cleared.status.code(), Some(0));
    assert!(
        stdout(&cleared).contains("ui-values.json"),
        "{}",
        stdout(&cleared)
    );
    assert_eq!(home.pushed(), serde_json::json!({}));
}

#[test]
fn ui_set_refuses_an_item_that_takes_no_value_and_a_class_that_is_not_a_word() {
    let home = Home::new("refuse");
    let button = home.verb(&["ui", "set", "user.button", "--text", "x"]);
    assert_eq!(button.status.code(), Some(3));
    assert!(
        stderr(&button).contains("only a `text` or `exec` item"),
        "{}",
        stderr(&button)
    );
    let typo = home.verb(&["ui", "set", "user.buidl", "--text", "x"]);
    assert_eq!(typo.status.code(), Some(3));
    assert!(
        stderr(&typo).contains("did you mean `user.build`"),
        "{}",
        stderr(&typo)
    );
    let class = home.verb(&["ui", "set", "user.build", "--class", "Not Ok"]);
    assert_eq!(class.status.code(), Some(2));
    let range = home.verb(&["ui", "set", "user.build", "--percentage", "140"]);
    assert_eq!(range.status.code(), Some(2));
}

#[test]
fn ui_explain_lists_every_dynamic_item_with_its_value_and_runs() {
    let home = Home::new("explain");
    let set = home.verb(&["ui", "set", "user.build", "--text", "green"]);
    assert_eq!(set.status.code(), Some(0), "{}", stderr(&set));
    std::fs::write(
        home.0.join("state/ui-explain.json"),
        r#"{ "user.battery": { "value": { "text": "81%" }, "source": "exec",
             "lastRun": 1, "durationMs": 12, "runs": 4, "failures": 1,
             "lastError": "timed out after 2s" } }"#,
    )
    .unwrap();
    let out = home.verb(&["ui", "explain", "--json"]);
    assert_eq!(out.status.code(), Some(0), "{}", stderr(&out));
    let rows: serde_json::Value = serde_json::from_str(&stdout(&out)).unwrap();
    let row = |id: &str| {
        rows.as_array()
            .unwrap()
            .iter()
            .find(|row| row["id"] == id)
            .cloned()
            .unwrap_or_else(|| panic!("no row for {id}: {rows}"))
    };
    let battery = row("user.battery");
    assert_eq!(battery["kind"], "exec");
    assert_eq!(battery["source"], "ui.toml");
    assert_eq!(battery["areas"], serde_json::json!(["status.right"]));
    assert_eq!(battery["value"]["text"], "81%");
    assert_eq!(battery["runs"], 4);
    assert_eq!(battery["failures"], 1);
    assert_eq!(battery["durationMs"], 12);
    assert_eq!(row("user.build")["value"]["text"], "green");
    assert_eq!(row("user.build")["from"], "pushed");
    assert_eq!(battery["from"], "exec");
    assert_eq!(row("user.cmd")["format"], "#{pane_current_command}");
    assert!(rows
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["id"] != "user.button"));

    let text = stdout(&home.verb(&["ui", "explain"]));
    assert!(text.contains("runs 4, failures 1"), "{text}");
    assert!(text.contains("last error: timed out after 2s"), "{text}");
}
