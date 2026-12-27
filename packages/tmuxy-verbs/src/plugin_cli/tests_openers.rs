//! `[[openers]]` at the install gate, and `tmuxy plugin open-with`.

use super::gate::{self, Subject};
use super::*;
use tmuxy_core::plugins::manifest::Manifest;

fn parsed(text: &str) -> Manifest {
    tmuxy_core::plugins::manifest::parse(text).unwrap()
}

const OPENER_MANIFEST: &str = r#"
[plugin]
api = 1
name = "tables"
version = "1.0.0"

[[openers]]
extensions = ["csv", "tsv"]
page = "pages/table.html"
command = ["bin/rows", "--plain"]
"#;

#[test]
fn the_gate_lists_openers_and_what_runs_on_open() {
    let m = parsed(OPENER_MANIFEST);
    let text = gate::render(
        &Subject {
            manifest: &m,
            source: "someone/tmuxy-tables",
            sha: None,
            previous: None,
        },
        false,
    );
    assert!(
        text.contains("openers   .csv .tsv on pages/table.html: bin/rows --plain"),
        "{text}"
    );
    assert!(
        text.contains("runs whenever `tmuxy open` is given a file of that type"),
        "{text}"
    );
}

#[test]
fn an_update_says_when_an_openers_types_page_or_command_change() {
    let old = parsed(OPENER_MANIFEST);
    assert!(gate::diff(&old, &old).is_empty());
    let moved = parsed(&OPENER_MANIFEST.replace("pages/table.html", "pages/grid.html"));
    let changes = gate::diff(&old, &moved);
    assert!(
        changes
            .iter()
            .any(|c| c.starts_with("~ opener .csv .tsv on pages/grid.html")),
        "{changes:?}"
    );
    let command = parsed(&OPENER_MANIFEST.replace("--plain", "--rich"));
    assert!(gate::diff(&old, &command)
        .iter()
        .any(|c| c.starts_with("~ opener") && c.contains("--rich")));
    let types = parsed(&OPENER_MANIFEST.replace("[\"csv\", \"tsv\"]", "[\"csv\"]"));
    let changes = gate::diff(&old, &types);
    assert!(
        changes.iter().any(|c| c.starts_with("+ opener .csv on")),
        "{changes:?}"
    );
    assert!(
        changes.iter().any(|c| c == "- opener csv tsv"),
        "{changes:?}"
    );
}

fn open_with_setup(tag: &str) -> Layout {
    let base = std::env::temp_dir().join(format!(
        "tmuxy-open-with-test-{tag}-{}-{}",
        std::process::id(),
        tmuxy_core::random::token()
    ));
    let dirs = Layout {
        config: base.join("config"),
        data: base.join("data"),
        state: base.join("state"),
        home: base.clone(),
    };
    let mut lock = tmuxy_core::plugins::lockfile::Lockfile::default();
    for (name, types) in [("tables", "[\"csv\", \"tsv\"]"), ("grid", "[\"csv\"]")] {
        let dir = base.join(name);
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        std::fs::create_dir_all(dir.join("pages")).unwrap();
        std::fs::write(dir.join("pages/table.html"), "<p>").unwrap();
        std::fs::write(dir.join("bin/rows"), "#!/bin/sh\n").unwrap();
        let text = OPENER_MANIFEST
            .replace("\"tables\"", &format!("\"{name}\""))
            .replace("[\"csv\", \"tsv\"]", types);
        std::fs::write(dir.join("tmuxy-plugin.toml"), text).unwrap();
        lock.upsert(tmuxy_core::plugins::lockfile::Entry::from_path(name, &dir));
    }
    lock.save(&dirs).unwrap();
    dirs
}

#[test]
fn open_with_lists_sets_and_unsets_a_pick() {
    let dirs = open_with_setup("pick");
    let ow = |ext: Option<&str>, plugin: Option<&str>, unset: bool| {
        open_with::open_with(
            &dirs,
            ext.map(String::from),
            plugin.map(String::from),
            unset,
            true,
        )
    };
    let listed = ow(None, None, false).unwrap();
    assert_eq!(
        listed["extensions"],
        serde_json::json!([
            { "extension": "csv", "plugins": ["grid", "tables"], "pick": null },
            { "extension": "tsv", "plugins": ["tables"], "pick": null },
        ])
    );
    ow(Some("csv"), Some("grid"), false).unwrap();
    let kept = tmuxy_core::plugins::lockfile::Lockfile::load(&dirs).unwrap();
    assert_eq!(kept.open_with.get("csv").map(String::as_str), Some("grid"));
    assert_eq!(
        ow(None, None, false).unwrap()["extensions"][0]["pick"],
        "grid"
    );
    let refused = ow(Some("tsv"), Some("grid"), false).unwrap_err();
    assert_eq!(refused.code, 1);
    assert!(
        refused.message.contains("does not open .tsv files"),
        "{}",
        refused.message
    );
    assert_eq!(ow(Some("csv"), None, false).unwrap_err().code, 2);
    assert_eq!(ow(Some("csv"), Some("grid"), true).unwrap_err().code, 2);
    ow(Some("csv"), None, true).unwrap();
    let kept = tmuxy_core::plugins::lockfile::Lockfile::load(&dirs).unwrap();
    assert!(kept.open_with.is_empty());
    let text = std::fs::read_to_string(dirs.lockfile()).unwrap();
    assert!(!text.contains("open_with"), "left out while empty: {text}");
}
