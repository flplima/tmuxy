use std::path::Path;
use std::time::{Duration, Instant};

use super::guards::{self, Closing, ClosingPane, Objection};
use super::lockfile::{Entry, Lockfile};
use super::manifest::{self, GuardEvent};
use super::tests::{dirs_in, scratch};
use super::*;

const GUARDED: &str = r#"
[plugin]
api = 1
name = "git-guard"
version = "0.1.0"

[[guards]]
id = "unpushed"
on = "tab.close"
command = ["bin/check", "--tab"]

[[guards]]
id = "dirty"
on = "pane.close"
command = ["bin/check"]
"#;

fn errors(text: &str) -> Vec<String> {
    manifest::parse(text)
        .unwrap_err()
        .iter()
        .map(|d| d.render("m.toml"))
        .collect()
}

#[test]
fn guards_parse_and_alone_are_enough_for_a_plugin() {
    let m = manifest::parse(GUARDED).unwrap();
    assert_eq!(m.guards.len(), 2);
    assert_eq!(m.guards[0].id, "unpushed");
    assert_eq!(m.guards[0].on, GuardEvent::TabClose);
    assert_eq!(m.guards[0].command, vec!["bin/check", "--tab"]);
    assert_eq!(m.guards[1].on, GuardEvent::PaneClose);
    assert!(m.capabilities().contains(&"guards"));
}

#[test]
fn a_bad_guard_is_an_error_on_its_line() {
    let errs = errors(&GUARDED.replace("on = \"tab.close\"", "on = \"window.close\""));
    assert_eq!(errs.len(), 1, "{errs:?}");
    assert!(errs[0].starts_with("m.toml:9:6:"), "{errs:?}");
    assert!(
        errs[0].contains("\"pane.close\" or \"tab.close\""),
        "{errs:?}"
    );

    let errs = errors(&GUARDED.replace("[\"bin/check\"]", "[\"../escape\"]"));
    assert_eq!(errs.len(), 1, "{errs:?}");
    assert!(errs[0].starts_with("m.toml:15:"), "{errs:?}");
    assert!(errs[0].contains("must stay inside the plugin"), "{errs:?}");

    let errs = errors(&GUARDED.replace("[\"bin/check\"]", "[\"/bin/sh\"]"));
    assert!(errs[0].contains("not absolute"), "{errs:?}");

    let errs = errors(&GUARDED.replace("id = \"dirty\"", "id = \"unpushed\""));
    assert_eq!(errs.len(), 1, "{errs:?}");
    assert!(errs[0].starts_with("m.toml:13:"), "{errs:?}");
    assert!(errs[0].contains("declared twice"), "{errs:?}");

    let errs = errors(&GUARDED.replace("id = \"dirty\"", "id = \"dirty\"\nshell = true"));
    assert!(errs[0].contains("unknown field `shell`"), "{errs:?}");
}

#[test]
fn the_panes_a_close_ends_are_read_from_list_panes() {
    let rows = "%1\t@2\tmain\t0\tzsh\t/a\n%3\t@2\tmain\t1\tvim\t/b c\n";
    let pane = guards::parse_panes(GuardEvent::PaneClose, "%1", rows).unwrap();
    assert_eq!(pane.pane, "%1");
    assert_eq!(pane.tab, "@2");
    assert_eq!(pane.session, "main");
    assert_eq!(
        pane.panes,
        vec![ClosingPane {
            id: "%1".into(),
            cwd: "/a".into(),
            command: "zsh".into()
        }]
    );
    let tab = guards::parse_panes(GuardEvent::TabClose, "@2", rows).unwrap();
    assert_eq!(tab.pane, "%3", "the tab's active pane");
    assert_eq!(tab.panes.len(), 2);
    assert_eq!(tab.panes[1].cwd, "/b c");
    assert_eq!(guards::parse_panes(GuardEvent::PaneClose, "%9", rows), None);
}

#[test]
fn a_reason_is_trimmed_and_capped() {
    assert_eq!(
        guards::message("  2 unpushed commits\n\n"),
        "2 unpushed commits"
    );
    assert_eq!(guards::message("a\nb\nc\nd\n"), "a\nb\nc…");
    assert_eq!(guards::message("x\x1b[31my"), "x [31my");
    let long = guards::message(&"z".repeat(1000));
    assert_eq!(long.chars().count(), 300);
    assert!(long.ends_with('…'));
}

/// A plugin whose guards are the shell scripts given, each `bin/<id>`.
fn install(base: &Path, guards: &[(&str, &str, &str)]) -> Layout {
    let dir = base.join("plugin");
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    let mut text = String::from("[plugin]\napi = 1\nname = \"g\"\nversion = \"1\"\n");
    for (id, on, script) in guards {
        text.push_str(&format!(
            "[[guards]]\nid = \"{id}\"\non = \"{on}\"\ncommand = [\"bin/{id}\"]\n"
        ));
        let path = dir.join("bin").join(id);
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    std::fs::write(dir.join(MANIFEST_FILE), text).unwrap();
    let dirs = dirs_in(base);
    let mut lock = Lockfile::default();
    lock.upsert(Entry::from_path("g", &dir));
    lock.save(&dirs).unwrap();
    dirs
}

fn closing(event: GuardEvent) -> Closing {
    Closing {
        event,
        pane: "%3".into(),
        tab: "@2".into(),
        session: "main".into(),
        panes: vec![ClosingPane {
            id: "%3".into(),
            cwd: "/work".into(),
            command: "vim".into(),
        }],
    }
}

fn objection(guard: &str, message: &str) -> Objection {
    Objection {
        plugin: "g".into(),
        guard: guard.into(),
        message: message.into(),
    }
}

#[test]
fn each_exit_is_a_yes_an_objection_or_a_could_not_check() {
    let base = scratch("guards-exits");
    let dirs = install(
        &base,
        &[
            ("fine", "pane.close", "exit 0"),
            (
                "objects",
                "pane.close",
                "echo '  2 unpushed commits  '; exit 1",
            ),
            ("silent", "pane.close", "exit 1"),
            ("broken", "pane.close", "echo ignored; exit 2"),
            ("slow", "pane.close", "sleep 60; exit 0"),
            ("tab", "tab.close", "exit 1"),
        ],
    );
    let started = Instant::now();
    let mut found = guards::run_guards(
        &dirs,
        &closing(GuardEvent::PaneClose),
        Duration::from_secs(3),
    );
    let took = started.elapsed();
    found.sort_by(|a, b| a.guard.cmp(&b.guard));
    assert_eq!(
        found,
        vec![
            objection("broken", "g: could not check (exited with status 2)"),
            objection("objects", "2 unpushed commits"),
            objection("silent", "g objects"),
            objection("slow", "g: could not check (timed out after 3s)"),
        ]
    );
    assert!(
        took < Duration::from_secs(30),
        "the slow guard was killed at its deadline, not waited out: {took:?}"
    );
    assert_eq!(
        found[1].describe(),
        "2 unpushed commits [g:objects]",
        "one line naming the guard"
    );
    let log = std::fs::read_to_string(log::path(&dirs, "g")).unwrap();
    assert!(
        log.contains("guard g:fine on pane.close of %3: no objection"),
        "{log}"
    );
    assert!(
        log.contains("guard g:slow on pane.close of %3: could not check"),
        "{log}"
    );
    assert!(
        !log.contains("g:tab"),
        "the other event's guard did not run: {log}"
    );
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn a_guard_gets_the_plugin_environment_and_the_panes_closing() {
    let base = scratch("guards-env");
    let out = base.join("env.out");
    let script = format!(
        "{{ echo \"$TMUXY_GUARD_EVENT|$TMUXY_TARGET_PANE|$TMUXY_TARGET_TAB|$TMUXY_PLUGIN_NAME|$(pwd)|$TMUX_SOCKET\"; \
         echo \"$TMUXY_PLUGIN_CONTEXT_JSON\"; }} > '{}'; read -r line; exit 0",
        out.display()
    );
    let dirs = install(&base, &[("env", "tab.close", &script)]);
    let found = guards::run_guards(
        &dirs,
        &closing(GuardEvent::TabClose),
        Duration::from_secs(5),
    );
    assert_eq!(found, Vec::new(), "stdin is null: `read` ends at once");
    let text = std::fs::read_to_string(&out).unwrap();
    let (vars, json) = text.split_once('\n').unwrap();
    let root = base.join("plugin").canonicalize().unwrap();
    assert_eq!(
        vars,
        format!(
            "tab.close|%3|@2|g|{}|{}",
            root.display(),
            crate::session::tmux_socket()
        )
    );
    let context: serde_json::Value = serde_json::from_str(json.trim()).unwrap();
    assert_eq!(context["trigger"], "guard");
    assert_eq!(context["guard"], "env");
    assert_eq!(context["event"], "tab.close");
    assert_eq!(context["tab"], "@2");
    assert_eq!(
        context["panes"],
        serde_json::json!([{ "id": "%3", "cwd": "/work", "command": "vim" }])
    );
    assert_eq!(context["pane"]["cwd"], "/work");
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn a_command_missing_from_the_plugin_is_a_could_not_check() {
    let base = scratch("guards-missing");
    let dirs = install(&base, &[("gone", "pane.close", "exit 0")]);
    std::fs::remove_file(base.join("plugin/bin/gone")).unwrap();
    let found = guards::run_guards(
        &dirs,
        &closing(GuardEvent::PaneClose),
        Duration::from_secs(5),
    );
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(
        found[0].message.starts_with("g: could not check ("),
        "{found:?}"
    );
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn a_close_with_no_guard_for_it_is_known_without_reading_tmux() {
    let base = scratch("guards-installed");
    assert!(!guards::installed_for(
        &dirs_in(&base),
        GuardEvent::PaneClose
    ));
    let dirs = install(&base, &[("unpushed", "tab.close", "exit 0")]);
    assert!(guards::installed_for(&dirs, GuardEvent::TabClose));
    assert!(!guards::installed_for(&dirs, GuardEvent::PaneClose));
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn no_plugins_no_objections() {
    let base = scratch("guards-none");
    let found = guards::run_guards(
        &dirs_in(&base),
        &closing(GuardEvent::PaneClose),
        Duration::from_secs(1),
    );
    assert_eq!(found, Vec::new());
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn the_inventory_names_the_closes_a_plugin_guards() {
    let base = scratch("guards-inventory");
    let dirs = install(
        &base,
        &[
            ("unpushed", "tab.close", "exit 0"),
            ("dirty", "tab.close", "exit 0"),
        ],
    );
    let plugins = inventory::build(&dirs, &registry::Registry::load(&dirs).unwrap());
    let json = serde_json::to_value(&plugins).unwrap();
    assert_eq!(json[0]["guards"], serde_json::json!(["tab.close"]));
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn the_apps_close_hears_the_guard_of_the_pane_it_closes() {
    let base = scratch("guards-app-close");
    let dirs = install(
        &base,
        &[(
            "dirty",
            "pane.close",
            "echo 'vim has unsaved files'; exit 1",
        )],
    );
    let rows = "%1\t@2\tmain\t0\tzsh\t/a\n%3\t@2\tmain\t1\tvim\t/work\n";
    assert_eq!(
        guards::objections_to(
            &dirs,
            GuardEvent::PaneClose,
            "%3",
            rows,
            Duration::from_secs(5)
        ),
        vec![objection("dirty", "vim has unsaved files")]
    );
    assert_eq!(
        guards::objections_to(
            &dirs,
            GuardEvent::PaneClose,
            "%9",
            rows,
            Duration::from_secs(5)
        ),
        Vec::new(),
        "a pane already gone closes nothing, and nothing objects"
    );
    assert_eq!(
        guards::list_panes("%3"),
        vec!["list-panes", "-t", "%3", "-F", guards::PANES_FORMAT]
    );
    let _ = std::fs::remove_dir_all(&base);
}
