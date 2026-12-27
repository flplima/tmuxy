use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::*;
use crate::control_mode::{CommandReply, MonitorCommand};
use crate::plugins::lockfile::{Entry, Lockfile};
use crate::ErrorKind;

const MANIFEST: &str = r#"
[plugin]
api = 1
name = "boards"
version = "0.1.0"

[[methods]]
page = "pages/board.html"
name = "rename"
title = "Rename"
args = { name = "string", color = "string?" }
command = ["bin/rename"]

[[methods]]
page = "pages/board.html"
name = "fail"
command = ["bin/fail"]
"#;

fn pane(id: &str) -> PaneId {
    PaneId::parse(id).unwrap()
}

struct Plugin {
    base: PathBuf,
    dirs: Layout,
    page: String,
}

impl Plugin {
    /// A plugin whose `rename` writes its stdin to `ran` and `fail` exits 3.
    fn new(tag: &str) -> Self {
        let base = std::env::temp_dir().join(format!(
            "tmuxy-preview-methods-{tag}-{}-{}",
            std::process::id(),
            crate::random::token()
        ));
        let dir = base.join("plugin");
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        std::fs::create_dir_all(dir.join("pages")).unwrap();
        std::fs::write(dir.join("pages/board.html"), "<p>board</p>").unwrap();
        std::fs::write(dir.join(crate::plugins::MANIFEST_FILE), MANIFEST).unwrap();
        let ran = base.join("ran");
        for (name, body) in [
            ("rename", format!("cat > {}", ran.display())),
            ("fail", "echo no >&2; exit 3".to_string()),
        ] {
            let path = dir.join("bin").join(name);
            std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let dirs = Layout {
            config: base.join("config"),
            data: base.join("data"),
            state: base.join("state"),
            home: base.clone(),
        };
        let mut lock = Lockfile::default();
        lock.upsert(Entry::from_path("boards", &dir));
        lock.save(&dirs).unwrap();
        let page = dir.join("pages/board.html").display().to_string();
        Self { base, dirs, page }
    }

    fn ran(&self) -> PathBuf {
        self.base.join("ran")
    }
}

impl Drop for Plugin {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

/// A monitor that answers the facts query with `facts` (its one line) and
/// logs every command it is sent.
fn fake_monitor(facts: String) -> (MonitorCommandSender, Arc<Mutex<Vec<String>>>) {
    let (tx, mut rx) = tokio::sync::mpsc::channel(8);
    let log = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&log);
    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            let MonitorCommand::RunCommandWithReply { command, reply } = cmd else {
                continue;
            };
            let output = if command.starts_with("display-message") {
                facts.clone()
            } else {
                String::new()
            };
            seen.lock().unwrap().push(command);
            let _ = reply.send(CommandReply {
                output,
                error: None,
            });
        }
    });
    (tx, log)
}

fn shows(page: &str) -> String {
    format!("preview\t{page}\t\t\t/tmp/tmux-1000/test\n")
}

fn nudges(log: &Mutex<Vec<String>>, pane: &PaneId) -> usize {
    let line = nudge_line(pane);
    log.lock().unwrap().iter().filter(|c| **c == line).count()
}

fn request(id: &str, method: &str, args: &str) -> Request {
    Request {
        pane: pane(id),
        method: method.to_string(),
        args: args.to_string(),
        timeout: Duration::from_secs(20),
    }
}

#[test]
fn the_facts_are_one_line_so_a_value_tmux_has_not_set_moves_no_other() {
    assert_eq!(
        facts_query(&pane("%4")),
        "display-message -p -t %4 \"#{@tmuxy-pane-widget}\\011#{@tmuxy-pane-preview}\\011\
         #{@tmuxy-pane-preview-data}\\011#{@tmuxy-pane-preview-source}\\011#{socket_path}\""
    );
    let read = |answer: &str| {
        let owned = parse_facts(&pane("%4"), answer);
        (
            owned.widget,
            owned.preview,
            owned.data,
            owned.source,
            owned.socket,
        )
    };
    let all = |w: &str, p: &str, d: &str, src: &str, s: &str| {
        (w.into(), p.into(), d.into(), src.into(), s.into())
    };
    assert_eq!(
        read("preview\t/a/b.html\t/a/d.json\t/a/rows.csv\t/tmp/sock\n"),
        all(
            "preview",
            "/a/b.html",
            "/a/d.json",
            "/a/rows.csv",
            "/tmp/sock"
        )
    );
    // No data file or no source: the socket is still the socket, and each
    // value stays in its own field.
    assert_eq!(
        read("preview\t/a/b.html\t\t\t/tmp/sock"),
        all("preview", "/a/b.html", "", "", "/tmp/sock")
    );
    assert_eq!(
        read("preview\t/a/b.html\t/a/d.json\t\t/tmp/sock"),
        all("preview", "/a/b.html", "/a/d.json", "", "/tmp/sock")
    );
    assert_eq!(
        read("preview\t/a/b.html\t\t/a/rows.csv\t/tmp/sock"),
        all("preview", "/a/b.html", "", "/a/rows.csv", "/tmp/sock")
    );
    assert_eq!(
        read("\t\t\t\t/tmp/sock\n"),
        all("", "", "", "", "/tmp/sock")
    );
    // A tab in a path, an answer cut short or the four fields of an older
    // shape: no page, and no guess.
    for odd in [
        "preview\t/a/b\tc.html\t\t\t/tmp/sock",
        "preview\t/a/b.html\t/a/d.json\t/tmp/sock",
        "/tmp/sock",
        "",
    ] {
        assert_eq!(read(odd), all("", "", "", "", ""), "{odd:?}");
    }
    assert_eq!(parse_facts(&pane("%4"), "").facts().pane, "%4");
}

#[test]
fn a_pane_that_is_no_page_lists_nothing_and_a_page_lists_its_methods() {
    let plugin = Plugin::new("list");
    let elsewhere = parse_facts(&pane("%1"), "preview\t/tmp/other.html\t\t\t/tmp/s\n");
    assert_eq!(list_for(&plugin.dirs, &elsewhere.facts()).unwrap(), vec![]);
    let shell = parse_facts(&pane("%1"), "\t\t\t\t/tmp/s\n");
    assert_eq!(list_for(&plugin.dirs, &shell.facts()).unwrap(), vec![]);

    let page = parse_facts(&pane("%1"), &shows(&plugin.page));
    let listed = list_for(&plugin.dirs, &page.facts()).unwrap();
    let names: Vec<&str> = listed.iter().map(|m| m.name.as_str()).collect();
    assert_eq!(names, ["rename", "fail"]);
    assert_eq!(listed[0].title.as_deref(), Some("Rename"));
    let wire = serde_json::to_value(&listed[0].args).unwrap();
    assert_eq!(
        wire,
        serde_json::json!([
            {"name": "color", "type": "string", "optional": true},
            {"name": "name", "type": "string", "optional": false},
        ])
    );
}

#[tokio::test]
async fn a_call_runs_through_the_helper_and_the_pane_is_nudged() {
    let plugin = Plugin::new("call");
    let (tx, log) = fake_monitor(shows(&plugin.page));
    let slots = CallSlots::default();
    let ran = call(
        &tx,
        &slots,
        plugin.dirs.clone(),
        request("%7", "rename", r#"{"name":"x"}"#),
    )
    .await
    .unwrap();
    assert_eq!(ran.status, 0);
    assert_eq!(
        std::fs::read_to_string(plugin.ran()).unwrap().trim(),
        r#"{"name":"x"}"#
    );
    assert_eq!(nudges(&log, &pane("%7")), 1);

    // A command that ran and failed still tells the page to look.
    let failed = call(
        &tx,
        &slots,
        plugin.dirs.clone(),
        request("%7", "fail", "{}"),
    )
    .await
    .unwrap();
    assert_eq!(failed.status, 3);
    assert_eq!(nudges(&log, &pane("%7")), 2);
}

#[tokio::test]
async fn a_refused_call_runs_nothing_and_nudges_nothing() {
    let plugin = Plugin::new("refused");
    let (tx, log) = fake_monitor(shows(&plugin.page));
    let slots = CallSlots::default();
    for (method, args, kind, says) in [
        ("nope", "{}", ErrorKind::Invalid, "rename, fail"),
        ("rename", "{}", ErrorKind::Invalid, "missing argument name"),
        ("rename", "[1]", ErrorKind::Invalid, "one JSON object"),
    ] {
        let err = call(
            &tx,
            &slots,
            plugin.dirs.clone(),
            request("%7", method, args),
        )
        .await
        .unwrap_err();
        assert_eq!(err.kind, kind, "{method} {args}");
        assert!(err.error.contains(says), "{err}");
    }
    let (tx, other) = fake_monitor("preview\n/tmp/x.html\n\n/tmp/s\n".to_string());
    let err = call(
        &tx,
        &slots,
        plugin.dirs.clone(),
        request("%7", "rename", "{}"),
    )
    .await
    .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Forbidden);
    assert!(!plugin.ran().exists());
    assert_eq!(nudges(&log, &pane("%7")) + nudges(&other, &pane("%7")), 0);
}

#[tokio::test]
async fn the_app_door_takes_16_kib_and_answers_for_the_status() {
    let plugin = Plugin::new("app");
    let (tx, _log) = fake_monitor(shows(&plugin.page));
    let slots = CallSlots::default();
    let door = |method: &str, args: String| {
        call_from_app(
            &tx,
            &slots,
            plugin.dirs.clone(),
            pane("%7"),
            method.into(),
            args,
        )
    };
    door("rename", r#"{"name":"x"}"#.into()).await.unwrap();
    let big = format!(r#"{{"name":"{}"}}"#, "x".repeat(APP_MAX_ARGS_BYTES));
    let err = door("rename", big).await.unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert!(err.error.contains("16384"), "{err}");
    let err = door("fail", "{}".into()).await.unwrap_err();
    assert!(err.error.contains("status 3: no"), "{err}");
}

#[test]
fn the_nudge_is_a_guarded_enter_and_the_pane_is_all_that_varies() {
    let line = nudge_line(&pane("%12"));
    assert_eq!(
        line,
        "'set-buffer' '-b' 'tmuxy-nudge-12' \"\\012\" ; \
         'if-shell' '-F' '-t' '%12' '#{==:#{@tmuxy-pane-widget},preview}' \
         'paste-buffer -d -b tmuxy-nudge-12 -t %12' 'delete-buffer -b tmuxy-nudge-12'"
    );
    let argv = nudge_commands(&pane("%12"));
    assert_eq!(argv.len(), 2, "the buffer and its guarded paste, one list");
    assert_eq!(argv[1][4], pane_previews_format());
    assert_eq!(
        nudge_line(&pane("%3")),
        line.replace("%12", "%3").replace("-12", "-3")
    );
}

#[test]
fn a_fifth_call_is_refused_and_one_enters_once_a_slot_ends() {
    let slots = CallSlots::default();
    let here = pane("%1");
    let held: Vec<Slot<'_>> = (0..MAX_IN_FLIGHT)
        .map(|_| slots.enter(&here).unwrap())
        .collect();
    let err = slots.enter(&here).unwrap_err();
    assert!(err.error.contains("too many calls waiting"), "{err}");
    assert!(slots.enter(&pane("%2")).is_ok(), "another pane has its own");
    let mut held = held;
    drop(held.pop());
    let again = slots.enter(&here);
    assert!(again.is_ok());
    drop(again);
    drop(held);
    assert!(slots.in_flight.lock().unwrap().is_empty());
}

#[test]
fn a_stderr_tail_is_the_end_and_never_splits_a_character() {
    assert_eq!(stderr_tail("  \n"), "");
    assert_eq!(stderr_tail("boom\n"), ": boom");
    let long = format!("{}é", "a".repeat(2 * STDERR_TAIL_BYTES));
    let tail = stderr_tail(&long);
    assert!(
        tail.ends_with('é') && tail.len() <= STDERR_TAIL_BYTES + 4,
        "{}",
        tail.len()
    );
}
