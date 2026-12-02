//! `tmuxy ui`: the layout verbs, as the CLI runs them. They read and write
//! files only (the layout's layers), so no tmux is involved.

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
            std::env::temp_dir().join(format!("tmuxy-ui-verbs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(home.join("config/tmuxy")).unwrap();
        Self(home)
    }

    fn ui_toml(&self, text: &str) {
        std::fs::write(self.0.join("config/tmuxy/ui.toml"), text).unwrap();
    }

    fn verb(&self, args: &[&str]) -> Output {
        verb_in(&self.0, "tmuxy-ui-verbs-unused", None, args)
    }

    fn json(&self, args: &[&str]) -> (Option<i32>, serde_json::Value) {
        let out = self.verb(args);
        let value = serde_json::from_str(&stdout(&out))
            .unwrap_or_else(|e| panic!("{args:?}: {e}: {}{}", stdout(&out), stderr(&out)));
        (out.status.code(), value)
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const CLOCK: &str = r##"
[areas."status.right"]
add = ["user.clock"]

[items."user.clock"]
kind = "text"
text = "#{t:window_activity}"
"##;

#[test]
fn ui_show_prints_every_area_and_who_set_what() {
    let home = Home::new("show");
    let (code, shown) = home.json(&["ui", "show", "--json"]);
    assert_eq!(code, Some(0));
    assert_eq!(shown["areas"]["menu.app"][0], "core.menu.pane");
    assert_eq!(
        shown["areas"]["status.left"],
        serde_json::json!(["core.status.hints"])
    );
    assert_eq!(
        shown["areas"]["topbar.left"],
        serde_json::json!([
            "core.topbar.menu",
            "core.topbar.left-sidebar",
            "core.topbar.left-sidebar-title"
        ])
    );
    assert_eq!(
        shown["areas"]["sidebar.left"],
        serde_json::json!(["core.panel.tree"])
    );
    assert_eq!(
        shown["areas"]["phone.bottom"],
        serde_json::json!(["core.phone.menu", "core.phone.tree", "core.phone.dock"])
    );
    assert_eq!(shown["areas"]["phone.keys"][0], "core.phone.key.esc");
    assert_eq!(shown["error"], serde_json::Value::Null);
    let text = stdout(&home.verb(&["ui", "show"]));
    assert!(text.contains("menu.app"), "{text}");
    assert!(
        text.contains("core.phone.key.esc, core.phone.key.tab"),
        "{text}"
    );

    home.ui_toml(CLOCK);
    let (_, shown) = home.json(&["ui", "show", "--origin", "--json"]);
    assert_eq!(
        shown["areas"]["status.right"][3],
        serde_json::json!({ "id": "user.clock", "origin": "ui.toml" })
    );
    assert_eq!(
        shown["areas"]["status.right"][0],
        serde_json::json!({ "id": "core.status.inbox", "origin": "ui.defaults.toml" })
    );
    assert_eq!(
        shown["items"]["user.clock"]["keys"]["kind"]["origin"],
        "ui.toml"
    );
    let (_, items) = home.json(&["ui", "items", "--json"]);
    let clock = items
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == "user.clock")
        .unwrap();
    assert_eq!(
        clock,
        &serde_json::json!({
            "id": "user.clock", "kind": "text", "source": "ui.toml",
            "areas": ["status.right"], "pinned": true,
        })
    );
}

#[test]
fn ui_edits_refuse_what_ui_toml_sets_and_name_what_is_not_there() {
    let home = Home::new("edits");
    home.ui_toml(CLOCK);
    let pinned = home.verb(&["ui", "hide", "user.clock"]);
    assert_eq!(pinned.status.code(), Some(1));
    assert!(stderr(&pinned).contains("is set in"), "{}", stderr(&pinned));
    assert!(stderr(&pinned).contains("ui.toml"), "{}", stderr(&pinned));
    assert!(!home.0.join("state/tmuxy.state.json").exists());

    let (code, missing) = home.json(&["ui", "hide", "user.clok", "--json"]);
    assert_eq!(code, Some(3));
    assert_eq!(missing["ok"], false);
    assert!(
        missing["error"]
            .as_str()
            .unwrap()
            .contains("did you mean `user.clock`"),
        "{missing}"
    );
    let area = home.verb(&["ui", "move", "user.clock", "--area", "status.rigth"]);
    assert_eq!(area.status.code(), Some(3));
    assert!(
        stderr(&area).contains("did you mean `status.right`"),
        "{}",
        stderr(&area)
    );

    let (code, reset) = home.json(&["ui", "reset", "--json"]);
    assert_eq!((code, &reset["ok"]), (Some(0), &serde_json::json!(true)));
    let usage = home.verb(&[
        "ui",
        "move",
        "user.clock",
        "--area",
        "status.left",
        "--first",
        "--after",
        "x",
    ]);
    assert_eq!(usage.status.code(), Some(2));
}

#[test]
fn a_ui_toml_that_does_not_parse_is_said_and_left_out() {
    let home = Home::new("broken");
    home.ui_toml("[areas.\"menu.app\"]\nitems = [\n");
    let out = home.verb(&["ui", "show"]);
    assert_eq!(out.status.code(), Some(0));
    assert!(stderr(&out).contains("ui.toml:"), "{}", stderr(&out));
    let (_, shown) = home.json(&["ui", "show", "--json"]);
    assert!(
        shown["error"]
            .as_str()
            .unwrap()
            .contains("shown without it"),
        "{shown}"
    );
}

#[test]
fn ui_schema_is_the_json_schema_of_a_layout() {
    let home = Home::new("schema");
    let (code, schema) = home.json(&["ui", "schema"]);
    assert_eq!(code, Some(0));
    assert_eq!(schema["title"], "LayoutFile");
    assert!(schema["definitions"]["ItemDef"]["properties"]["kind"].is_object());
}
