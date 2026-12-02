//! `tmuxy preset`: list, apply (dry run and for real) and export, as the CLI
//! runs them, against a linked plugin. They read and write files only (the
//! lockfile, the plugin, the state), so no tmux is involved.

// A test starts its own processes: clippy.toml's spawn ban holds for what
// ships.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::process::Output;

#[path = "common/verb.rs"]
mod verb;
use verb::{stderr, stdout, verb_in};

const MANIFEST: &str = r#"[plugin]
api = 1
name = "look"
version = "1.0.0"

[ui.items."look.clock"]
kind = "exec"
exec = ["bin/clock"]

[ui.areas."status.right"]
add = ["look.clock"]

[[presets]]
id = "calm"
title = "Calm"
file = "presets/calm.toml"
theme = "nord"
"#;

const CALM: &str = r#"[areas."status.right"]
items = ["look.clock", "core.status.session"]

[areas."status.left"]
items = []
"#;

struct Home(PathBuf);

impl Home {
    fn new(name: &str) -> Self {
        let home =
            std::env::temp_dir().join(format!("tmuxy-preset-verbs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let plugin = home.join("tmuxy-look");
        std::fs::create_dir_all(plugin.join("presets")).unwrap();
        std::fs::create_dir_all(plugin.join("bin")).unwrap();
        std::fs::write(plugin.join("tmuxy-plugin.toml"), MANIFEST).unwrap();
        std::fs::write(plugin.join("presets/calm.toml"), CALM).unwrap();
        std::fs::write(plugin.join("bin/clock"), "#!/bin/sh\ndate +%H:%M\n").unwrap();
        let config = home.join("config/tmuxy");
        std::fs::create_dir_all(&config).unwrap();
        let lock =
            serde_json::json!({ "version": 1, "plugins": [{ "name": "look", "path": plugin }] });
        std::fs::write(config.join("plugins.json"), lock.to_string()).unwrap();
        Self(home)
    }

    fn verb(&self, args: &[&str]) -> Output {
        verb_in(&self.0, "tmuxy-preset-verbs-unused", None, args)
    }

    fn json(&self, args: &[&str]) -> (Option<i32>, serde_json::Value) {
        let out = self.verb(args);
        let value = serde_json::from_str(&stdout(&out))
            .unwrap_or_else(|e| panic!("{args:?}: {e}: {}{}", stdout(&out), stderr(&out)));
        (out.status.code(), value)
    }

    fn status_right(&self) -> serde_json::Value {
        self.json(&["ui", "show", "--json"]).1["areas"]["status.right"].clone()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_preset_is_listed_shown_applied_and_undone() {
    let home = Home::new("apply");
    let (code, list) = home.json(&["preset", "list", "--json"]);
    assert_eq!(code, Some(0));
    let rows = list.as_array().unwrap();
    let named: Vec<String> = rows
        .iter()
        .map(|r| {
            format!(
                "{}:{}",
                r["plugin"].as_str().unwrap(),
                r["id"].as_str().unwrap()
            )
        })
        .collect();
    assert_eq!(
        named,
        [
            "core:minimal",
            "core:tmux-classic",
            "core:cockpit",
            "look:calm"
        ],
        "tmuxy's own first"
    );
    assert_eq!(
        rows[3],
        serde_json::json!({ "plugin": "look", "id": "calm", "title": "Calm", "theme": "nord" })
    );
    assert!(stdout(&home.verb(&["preset", "list"])).contains("look:calm  Calm  (theme nord)"));
    let before = home.status_right();
    assert_eq!(
        before.as_array().unwrap().last().unwrap(),
        "look.clock",
        "[ui] placed it"
    );

    let (code, dry) = home.json(&["preset", "apply", "look:calm", "--dry-run", "--json"]);
    assert_eq!(code, Some(0));
    assert_eq!(dry["dryRun"], true);
    let right = dry["areas"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["area"] == "status.right")
        .unwrap();
    assert_eq!(right["before"], before);
    assert_eq!(
        right["after"],
        serde_json::json!(["look.clock", "core.status.session"])
    );
    assert_eq!(home.status_right(), before, "a dry run writes nothing");
    let text = stdout(&home.verb(&["preset", "apply", "look:calm", "--dry-run"]));
    assert!(text.contains("status.right\n  - "), "{text}");
    assert!(
        text.contains("  + look.clock, core.status.session\n"),
        "{text}"
    );
    assert!(text.contains("theme  nord"), "{text}");

    let (code, _) = home.json(&["preset", "apply", "look:calm", "--json"]);
    assert_eq!(code, Some(0));
    assert_eq!(
        home.status_right(),
        serde_json::json!(["look.clock", "core.status.session"])
    );
    let (code, _) = home.json(&["ui", "reset", "--json"]);
    assert_eq!(code, Some(0));
    assert_eq!(home.status_right(), before, "ui reset undoes it");

    let (code, missing) = home.json(&["preset", "apply", "look:loud", "--json"]);
    assert_eq!(code, Some(3), "{missing}");
}

#[test]
fn ui_toml_keeps_what_it_sets_and_the_apply_says_so() {
    let home = Home::new("pinned");
    std::fs::write(
        home.0.join("config/tmuxy/ui.toml"),
        "[areas.\"status.left\"]\nitems = [\"core.status.hints\"]\n",
    )
    .unwrap();
    let (_, plan) = home.json(&["preset", "apply", "look:calm", "--json"]);
    assert_eq!(
        plan["pinned"],
        serde_json::json!(["the list of `status.left`"])
    );
    let (_, shown) = home.json(&["ui", "show", "--json"]);
    assert_eq!(
        shown["areas"]["status.left"],
        serde_json::json!(["core.status.hints"])
    );
}

#[test]
fn an_export_is_a_plugin_that_passes_its_check() {
    let home = Home::new("export");
    home.json(&["preset", "apply", "look:calm", "--json"]);
    let out_dir = home.0.join("out");
    std::fs::create_dir_all(&out_dir).unwrap();
    let dir = out_dir.to_str().unwrap();
    let (code, done) = home.json(&["preset", "export", "mine", "--dir", dir, "--json"]);
    assert_eq!(code, Some(0), "{done}");
    assert_eq!(done["theme"], "nord");
    let path = done["path"].as_str().unwrap().to_string();
    let check = home.verb(&["plugin", "check", &path]);
    assert!(
        check.status.success(),
        "{}{}",
        stdout(&check),
        stderr(&check)
    );
    let preset = std::fs::read_to_string(PathBuf::from(&path).join("presets/mine.toml")).unwrap();
    assert!(preset.contains("look.clock"), "{preset}");
    let (code, _) = home.json(&["preset", "export", "mine", "--dir", dir, "--json"]);
    assert_eq!(code, Some(1), "never over an existing dir");
}

#[test]
fn a_built_in_preset_applies_with_no_plugin_and_resets() {
    let home = Home::new("builtin");
    let (code, _) = home.json(&["preset", "apply", "core:minimal", "--json"]);
    assert_eq!(code, Some(0));
    let (_, shown) = home.json(&["ui", "show", "--json"]);
    for area in ["status.left", "status.center", "status.right"] {
        assert_eq!(shown["areas"][area], serde_json::json!([]), "{area}");
    }
    assert_eq!(
        shown["areas"]["topbar.left"],
        serde_json::json!(["core.topbar.menu"])
    );

    let (code, _) = home.json(&["preset", "apply", "core:tmux-classic", "--json"]);
    assert_eq!(code, Some(0));
    assert_eq!(
        home.status_right(),
        serde_json::json!(["core.status.host", "core.status.clock"]),
        "an apply replaces the whole state layer"
    );
    home.json(&["ui", "reset", "--json"]);
    assert_eq!(home.status_right().as_array().unwrap().len(), 4);

    let (code, _) = home.json(&["preset", "apply", "core:loud", "--json"]);
    assert_eq!(code, Some(3));
}
