//! `tmuxy pane call`'s flow against a pane that answers like tmux: the exit
//! code and message each end keeps, the `--json` shapes, and that a call it
//! refuses runs nothing. The check and the run are
//! `tmuxy_core::plugins::methods`'s, tested there.

use std::path::PathBuf;
use std::sync::Mutex;

use super::*;
use tmuxy_core::ask::Argv;
use tmuxy_core::plugins::lockfile::{Entry, Lockfile};
use tmuxy_core::CommandError;

const MANIFEST: &str = r#"
[plugin]
api = 1
name = "boards"
version = "0.1.0"

[[methods]]
page = "pages/board.html"
name = "rename"
title = "Rename..."
args = { name = "string", color = "string?" }
command = ["bin/rename"]

[[methods]]
page = "pages/board.html"
name = "fail"
command = ["bin/fail"]
"#;

/// Pane `%3`, whose options are `said`, tab-separated; a pane `%9` is gone.
/// Answers a read with `.0`, and keeps every list of commands it was told to
/// run.
struct Fake(Mutex<String>, Mutex<Vec<Vec<Argv>>>);

impl Fake {
    fn new(read: impl Into<String>) -> Self {
        Self(Mutex::new(read.into()), Mutex::default())
    }

    fn typed(&self) -> Vec<Vec<Argv>> {
        self.1.lock().unwrap().clone()
    }
}

impl ask::Tmux for Fake {
    async fn read(&self, argv: Argv) -> Result<String, CommandError> {
        if argv.iter().any(|a| a == "%9") {
            return Err(CommandError::tmux("can't find pane: %9"));
        }
        Ok(format!("%3\t{}", self.0.lock().unwrap()))
    }

    async fn mutate(&self, commands: Vec<Argv>) -> Result<(), CommandError> {
        self.1.lock().unwrap().push(commands);
        Ok(())
    }
}

struct Setup {
    dirs: Layout,
    page: String,
    marker: PathBuf,
}

fn setup(tag: &str) -> Setup {
    let base = std::env::temp_dir().join(format!(
        "tmuxy-call-test-{tag}-{}-{}",
        std::process::id(),
        tmuxy_core::random::token()
    ));
    let plugin = base.join("plugin");
    std::fs::create_dir_all(plugin.join("bin")).unwrap();
    std::fs::create_dir_all(plugin.join("pages")).unwrap();
    std::fs::write(plugin.join("pages/board.html"), "<p>").unwrap();
    std::fs::write(plugin.join("tmuxy-plugin.toml"), MANIFEST).unwrap();
    let marker = base.join("ran");
    for (name, body) in [
        (
            "rename",
            format!("cat; touch {}; echo warned >&2", marker.display()),
        ),
        (
            "fail",
            format!("touch {}; echo partial; exit 3", marker.display()),
        ),
    ] {
        let path = plugin.join("bin").join(name);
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
    lock.upsert(Entry::from_path("boards", &plugin));
    lock.save(&dirs).unwrap();
    Setup {
        dirs,
        page: plugin.join("pages/board.html").display().to_string(),
        marker,
    }
}

fn args(target: &str, method: Option<&str>, json: &str, extra: &[&str]) -> CallArgs {
    let mut v = vec!["--target", target];
    if let Some(m) = method {
        v.extend(["--method", m]);
    }
    if !json.is_empty() {
        v.extend(["--args", json]);
    }
    v.extend(extra);
    <Wrapper as clap::Parser>::try_parse_from(std::iter::once("t").chain(v))
        .unwrap_or_else(|e| panic!("{e}"))
        .call
}

#[derive(clap::Parser)]
struct Wrapper {
    #[command(flatten)]
    call: CallArgs,
}

fn showing(setup: &Setup) -> Fake {
    Fake::new(format!("preview\t{}\t\t\t/tmp/sock", setup.page))
}

async fn go_with(fake: &Fake, setup: &Setup, a: CallArgs) -> Result<Rendered, (i32, String)> {
    go(fake, &setup.dirs, a).await
}

fn refused(result: Result<Rendered, (i32, String)>) -> (i32, String) {
    match result {
        Ok(r) => (r.code, r.stderr),
        Err(e) => e,
    }
}

#[tokio::test]
async fn a_call_prints_the_answer_as_it_is_and_the_commands_stderr_on_stderr() {
    let s = setup("answer");
    let said = go_with(
        &showing(&s),
        &s,
        args("%3", Some("rename"), "{\"name\":\"x\"}", &[]),
    )
    .await
    .unwrap();
    assert_eq!(said.code, 0);
    assert_eq!(said.stdout, "{\"name\":\"x\"}\n");
    assert_eq!(said.stderr, "warned\n");

    let json = go_with(
        &showing(&s),
        &s,
        args("%3", Some("rename"), "{\"name\":\"x\"}", &["--json"]),
    )
    .await
    .unwrap();
    assert_eq!(json.code, 0);
    let value: serde_json::Value = serde_json::from_str(&json.stdout).unwrap();
    assert_eq!(
        value,
        serde_json::json!({"ok": true, "output": "{\"name\":\"x\"}\n"})
    );
}

#[tokio::test]
async fn another_status_is_exit_1_with_the_status_and_the_output() {
    let s = setup("status");
    let text = go_with(&showing(&s), &s, args("%3", Some("fail"), "", &[]))
        .await
        .unwrap();
    assert_eq!((text.code, text.stdout.as_str()), (1, "partial\n"));
    assert!(
        text.stderr.contains("exited with status 3"),
        "{}",
        text.stderr
    );

    let json = go_with(&showing(&s), &s, args("%3", Some("fail"), "", &["--json"]))
        .await
        .unwrap();
    assert_eq!(json.code, 1);
    let value: serde_json::Value = serde_json::from_str(&json.stdout).unwrap();
    assert_eq!(value["ok"], false);
    assert_eq!(value["code"], 1);
    assert_eq!(value["status"], 3);
    assert_eq!(value["output"], "partial\n");
    assert!(value["error"].as_str().unwrap().contains("status 3"));
}

#[tokio::test]
async fn a_refusal_is_exit_2_or_3_and_nothing_runs() {
    let s = setup("refused");
    let cases: Vec<(CallArgs, i32, &str)> = vec![
        (
            args("%3", Some("rename"), "{}", &[]),
            2,
            "missing argument name",
        ),
        (args("%3", Some("rename"), "[1]", &[]), 2, "one JSON object"),
        (
            args("%3", Some("rename"), "{\"name\":\"x\",\"z\":1}", &[]),
            2,
            "unknown argument z",
        ),
        (
            args("%3", Some("nope"), "{}", &[]),
            2,
            "it has rename, fail",
        ),
        (
            args("%3", Some("rename"), "{\"name\":\"x\"}", &["--for", "soon"]),
            2,
            "not a duration",
        ),
        (
            args("%3", None, "", &[]),
            2,
            "a method (or --list) is required",
        ),
        (
            args("%3", Some("rename"), "", &["--list"]),
            2,
            "--list takes no method",
        ),
        (args("3", Some("rename"), "", &[]), 2, "not a pane id"),
        (args("%9", Some("rename"), "{}", &[]), 3, "no such pane: %9"),
    ];
    for (a, code, says) in cases {
        let fake = showing(&s);
        let (got, message) = refused(go_with(&fake, &s, a).await);
        assert_eq!(got, code, "{says}: {message}");
        assert!(message.contains(says), "{message}");
        assert!(fake.typed().is_empty(), "{says}: a refusal types nothing");
    }
    let shell = Fake::new("\t\t\t\t/tmp/sock");
    let (code, message) = refused(go_with(&shell, &s, args("%3", Some("rename"), "{}", &[])).await);
    assert_eq!(code, 3, "{message}");
    assert!(message.contains("not showing a page"), "{message}");
    assert!(!s.marker.exists(), "no refused call ran its command");
    assert!(shell.typed().is_empty());

    let json = failure(true, 3, "no such pane: %9", &[]);
    let value: serde_json::Value = serde_json::from_str(&json.stdout).unwrap();
    assert_eq!(
        value,
        serde_json::json!({"ok": false, "error": "no such pane: %9", "code": 3})
    );
}

#[tokio::test]
async fn list_names_each_method_with_its_title_and_arguments() {
    let s = setup("list");
    let text = go_with(&showing(&s), &s, args("%3", None, "", &["--list"]))
        .await
        .unwrap();
    assert_eq!(
        text.stdout,
        "rename\tRename...\tcolor: string?, name: string\nfail\t\t\n"
    );
    let json = go_with(
        &showing(&s),
        &s,
        args("%3", None, "", &["--list", "--json"]),
    )
    .await
    .unwrap();
    let value: serde_json::Value = serde_json::from_str(&json.stdout).unwrap();
    assert_eq!(value[0]["name"], "rename");
    assert_eq!(value[0]["title"], "Rename...");
    assert_eq!(
        value[0]["args"][1],
        serde_json::json!({"name": "name", "type": "string", "optional": false})
    );
    assert_eq!(value[1]["args"], serde_json::json!([]));

    let shell = Fake::new("\t\t\t\t/tmp/sock");
    let (code, _) = refused(go_with(&shell, &s, args("%3", None, "", &["--list"])).await);
    assert_eq!(code, 3);
}

#[test]
fn a_command_that_timed_out_or_did_not_start_is_exit_1() {
    let timed_out = render_call(false, Err(CallError::Failed("timed out after 1s".into())));
    assert_eq!(timed_out.code, 1);
    assert!(timed_out.stderr.contains("timed out after 1s"));
    let json = render_call(true, Err(CallError::Failed("x".into())));
    assert_eq!(json.code, 1);
    assert!(json.stdout.contains("\"code\":1"), "{}", json.stdout);

    let cut = render_call(
        true,
        Ok(Ran {
            status: 0,
            stdout: "x".into(),
            stdout_cut: true,
            stderr: String::new(),
        }),
    );
    assert!(cut.stdout.contains("\"truncated\":true"), "{}", cut.stdout);
    assert!(cut.stderr.contains("the rest was dropped"));
}

#[tokio::test]
async fn a_call_that_ran_types_the_guarded_enter_whatever_its_status() {
    let s = setup("nudge");
    let pane = PaneId::parse("%3").unwrap();
    for (method, json) in [("rename", "{\"name\":\"x\"}"), ("fail", "")] {
        let fake = showing(&s);
        go_with(&fake, &s, args("%3", Some(method), json, &[]))
            .await
            .unwrap();
        assert_eq!(
            fake.typed(),
            vec![preview::nudge_commands(&pane)],
            "{method}"
        );
    }
}

#[tokio::test]
async fn listing_types_nothing() {
    let s = setup("list-nudge");
    let fake = showing(&s);
    go_with(&fake, &s, args("%3", None, "", &["--list"]))
        .await
        .unwrap();
    assert!(fake.typed().is_empty());
}
