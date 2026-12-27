//! `pane_list`, `pane_capture` and `pane_wait_for` on a pane that shows a
//! page, and on a terminal. The reader is tested in tmuxy-core; here is the
//! endpoint around it: what the list says, what a capture answers, that a
//! wait reads the file again, and that all three are reads.

use super::tmux::{parse_panes, Tmux};
use super::tools;
use super::Caller;
use crate::state::AppState;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use tmuxy_core::control_mode::{CommandReply, MonitorCommand};
use tmuxy_core::session::SessionName;

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tmuxy-mcp-page-{}-{}",
            std::process::id(),
            tmuxy_core::random::token()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn write(&self, name: &str, text: &str) -> String {
        let path = self.0.join(name);
        std::fs::write(&path, text).unwrap();
        path.display().to_string()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A monitor with pane `%3` whose widget, page and data file are as given
/// (`widget` empty for a terminal showing `hello`).
fn monitor(read_only: bool, widget: &str, page: &str, data: &str) -> (Tmux, Caller) {
    monitor_rewriting(read_only, widget, page, data, "", None)
}

/// [`monitor`], for a page a plugin's opener opened `source` in.
fn monitor_opened(page: &str, data: &str, source: &str) -> (Tmux, Caller) {
    monitor_rewriting(true, "preview", page, data, source, None)
}

/// [`monitor`], where `rewrite` (a file and its new text) is written when
/// the pane's facts are asked for the second time: the page changes between
/// two polls of a wait, with no clock to measure it by.
fn monitor_rewriting(
    read_only: bool,
    widget: &str,
    page: &str,
    data: &str,
    source: &str,
    rewrite: Option<(String, String)>,
) -> (Tmux, Caller) {
    let (tx, mut rx) = tokio::sync::mpsc::channel(32);
    let (widget, page, data) = (widget.to_string(), page.to_string(), data.to_string());
    let source = source.to_string();
    tokio::spawn(async move {
        let mut asked = 0;
        while let Some(cmd) = rx.recv().await {
            let MonitorCommand::RunCommandWithReply { command, reply } = cmd else {
                continue;
            };
            let output = if command.starts_with("list-panes") {
                format!("%3\t@1\t80\t24\t1\t\t\tzsh\tdoc\t\t{widget}\t{page}\t{source}\t/work\n")
            } else if command.contains("#{@tmuxy-pane-widget}") {
                asked += 1;
                if let (2, Some((path, text))) = (asked, &rewrite) {
                    std::fs::write(path, text).unwrap();
                }
                format!("{widget}\t{page}\t{data}\t{source}\t/tmp/tmux-1000/mcp-test\n")
            } else if command.contains("capture-pane") {
                "0 0 80 24\nhello from the terminal\n".to_string()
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
        read_only,
        name: None,
    };
    (Tmux::with_channel(&state, &session, tx), caller)
}

async fn run(tmux: &Tmux, caller: &Caller, tool: &str, args: Value) -> Result<Value, String> {
    tools::run(tool, tmux, caller, &args)
        .await
        .map_err(|e| e.error)
}

#[test]
fn a_page_names_its_file_and_a_terminal_names_no_widget() {
    let listing = "%1\t@1\t80\t24\t1\t\t\tzsh\t\tsh\t\t\t\t/work\n\
                   %2\t@1\t80\t24\t0\t\t\tzsh\t\tdoc\tpreview\t/docs/a.md\t\t/work\n\
                   %3\t@1\t80\t24\t0\t\t\tzsh\t\tdoc\tpreview\t/docs/a\tb.md\t\t/work\n\
                   %4\t@1\t80\t24\t0\t\t\tzsh\t\tdoc\tpreview\t/docs/a.md\t\t/work/with\ta tab\n\
                   %5\t@1\t80\t24\t0\t\t\tzsh\t\tdoc\tpreview\t/docs/a\tb.md\t\t/work/with\ta tab\n\
                   %6\t@1\t80\t24\t0\t\t\tzsh\t\tdoc\tother\t\t\t/work\n\
                   %7\t@1\t80\t24\t0\t\t\tzsh\t\tdoc\tpreview\t\t\t/work\n";
    let panes = parse_panes(listing);
    let seen: Vec<(Option<&str>, Option<&str>, &str)> = panes
        .iter()
        .map(|p| (p.widget.as_deref(), p.file.as_deref(), p.cwd.as_str()))
        .collect();
    assert_eq!(
        seen,
        [
            (None, None, "/work"),
            (Some("preview"), Some("/docs/a.md"), "/work"),
            (Some("preview"), Some("/docs/a\tb.md"), "/work"),
            (Some("preview"), Some("/docs/a.md"), "/work/with\ta tab"),
            (Some("preview"), Some("/docs/a\tb.md"), "/work/with\ta tab"),
            (Some("other"), None, "/work"),
            (Some("preview"), None, "/work"),
        ]
    );
    let terminal = serde_json::to_value(&panes[0]).unwrap();
    assert!(terminal.get("widget").is_none() && terminal.get("file").is_none());
    let page = serde_json::to_value(&panes[1]).unwrap();
    assert_eq!(
        (&page["widget"], &page["file"]),
        (&json!("preview"), &json!("/docs/a.md"))
    );
}

/// A tab in the page's file, the opened file or the folder, alone and
/// together, with and without a source, is told from the next path by the
/// next field that starts with `/`. A tab followed by `/` inside the opened
/// file's path, and an opened file's path ending in a tab, are not told.
#[test]
fn a_tab_in_any_of_the_three_paths_keeps_each_path_whole_but_one_case() {
    let row = |file: &str, source: &str, cwd: &str| {
        format!("%3\t@1\t80\t24\t1\t\t\tzsh\t\tdoc\tpreview\t{file}\t{source}\t{cwd}\n")
    };
    let read = |file: &str, source: &str, cwd: &str| {
        let panes = parse_panes(&row(file, source, cwd));
        let pane = &panes[0];
        (
            pane.file.clone().unwrap(),
            pane.source.clone(),
            pane.cwd.clone(),
        )
    };
    let (p, t, w) = ("/p/page.html", "/s/rows.csv", "/work");
    let (tp, tt, tw) = ("/p/a\tpage.html", "/s/a\trows.csv", "/work/a\tb");
    let slash = "/p/a\t/b.html";
    for (file, source, cwd) in [
        (p, "", w),
        (p, t, w),
        (tp, "", w),
        (tp, t, w),
        (p, tt, w),
        (p, "", tw),
        (p, t, tw),
        (tp, tt, w),
        (tp, "", tw),
        (tp, t, tw),
        (p, tt, tw),
        (tp, tt, tw),
        (slash, "", w),
        (slash, t, w),
        (slash, tt, tw),
    ] {
        let want = (
            file.to_string(),
            (!source.is_empty()).then(|| source.to_string()),
            cwd.to_string(),
        );
        assert_eq!(read(file, source, cwd), want, "{file:?} {source:?} {cwd:?}");
    }
    // The cases that cannot be told: the opened file's tab and `/` reads as
    // the page's file's tail, and a trailing tab reads as no source.
    assert_eq!(
        read(p, "/s/a\t/b.csv", w),
        ("/p/page.html\t/s/a".into(), Some("/b.csv".into()), w.into())
    );
    assert_eq!(
        read(p, "/s/a\t", w),
        ("/p/page.html\t/s/a".into(), None, w.into())
    );
    let page = serde_json::to_value(&parse_panes(&row(p, t, w))[0]).unwrap();
    assert_eq!(page["source"], t);
    let none = serde_json::to_value(&parse_panes(&row(p, "", w))[0]).unwrap();
    assert!(none.get("source").is_none());
}

#[tokio::test]
async fn pane_list_says_which_pane_is_a_page() {
    let dir = Folder::new();
    let file = dir.write("a.md", "# A");
    let (tmux, caller) = monitor(true, "preview", &file, "");
    let listed = run(&tmux, &caller, "pane_list", json!({})).await.unwrap();
    assert_eq!(listed["panes"][0]["widget"], "preview");
    assert_eq!(listed["panes"][0]["file"], file.as_str());
}

#[tokio::test]
async fn a_capture_of_a_page_is_its_file_and_its_data_in_read_only_mode_too() {
    let dir = Folder::new();
    let file = dir.write("board.html", "<h1>Board</h1><script>draw()</script>");
    let data = dir.write("board.json", r#"{"cards":[1]}"#);
    let (tmux, caller) = monitor(true, "preview", &file, &data);
    let seen = run(
        &tmux,
        &caller,
        "pane_capture",
        json!({ "pane": "doc", "scrollback": 50 }),
    )
    .await
    .unwrap();
    assert_eq!(
        seen,
        json!({
            "paneId": "%3",
            "text": "<h1>Board</h1><script>draw()</script>",
            "widget": "preview",
            "file": file,
            "kind": "html",
            "dataFile": data,
            "data": { "cards": [1] },
        })
    );
    for tool in ["pane_list", "pane_capture", "pane_wait_for"] {
        assert_eq!(
            tools::find(tool, true).map(|t| t.changes),
            Some(false),
            "{tool}"
        );
    }
}

#[tokio::test]
async fn a_capture_of_a_page_an_opener_opened_names_the_file_it_shows() {
    let dir = Folder::new();
    let file = dir.write("table.html", "<table></table>");
    let (tmux, caller) = monitor_opened(&file, "", "/data/rows.csv");
    let seen = run(&tmux, &caller, "pane_capture", json!({}))
        .await
        .unwrap();
    assert_eq!(seen["file"], file.as_str());
    assert_eq!(seen["source"], "/data/rows.csv");
    assert_eq!(seen["text"], "<table></table>");
    let (tmux, caller) = monitor_opened(&file, "", "rows.csv");
    let seen = run(&tmux, &caller, "pane_capture", json!({}))
        .await
        .unwrap();
    assert!(seen.get("source").is_none(), "a relative path is none");
}

#[tokio::test]
async fn a_page_with_no_data_file_has_neither_key_and_a_bad_one_has_no_value() {
    let dir = Folder::new();
    let file = dir.write("a.html", "<p>x</p>");
    let (tmux, caller) = monitor(false, "preview", &file, "");
    let plain = run(&tmux, &caller, "pane_capture", json!({}))
        .await
        .unwrap();
    assert!(plain.get("dataFile").is_none() && plain.get("data").is_none());

    let bad = dir.write("bad.json", "{nope");
    let (tmux, caller) = monitor(false, "preview", &file, &bad);
    let seen = run(&tmux, &caller, "pane_capture", json!({}))
        .await
        .unwrap();
    assert_eq!(seen["dataFile"], bad.as_str());
    assert!(seen.get("data").is_none());
}

#[tokio::test]
async fn a_page_whose_file_cannot_be_shown_is_a_tool_error() {
    let dir = Folder::new();
    let file = dir.0.join("gone.md").display().to_string();
    let (tmux, caller) = monitor(false, "preview", &file, "");
    let err = run(&tmux, &caller, "pane_capture", json!({}))
        .await
        .unwrap_err();
    assert!(err.contains("gone.md"), "{err}");
}

#[tokio::test]
async fn a_terminal_is_captured_as_before() {
    let (tmux, caller) = monitor(false, "", "", "");
    let seen = run(&tmux, &caller, "pane_capture", json!({}))
        .await
        .unwrap();
    assert_eq!(seen["text"], "hello from the terminal");
    assert_eq!(seen["width"], 80);
    assert!(seen.get("widget").is_none() && seen.get("file").is_none());
}

#[tokio::test]
async fn a_wait_on_a_terminal_matches_its_screen() {
    let (tmux, caller) = monitor(false, "", "", "");
    let seen = run(
        &tmux,
        &caller,
        "pane_wait_for",
        json!({ "pattern": "from the (\\w+)" }),
    )
    .await
    .unwrap();
    assert_eq!(seen["matched"], "from the terminal");
}

/// A page's file that is not there on one poll is not ready yet: the wait
/// goes on to the poll that finds it, and only a timeout says it is gone.
#[tokio::test]
async fn a_wait_on_a_page_goes_on_while_its_file_is_away() {
    let dir = Folder::new();
    let file = dir.0.join("late.md").display().to_string();
    let rewrite = Some((file.clone(), "it is here\n".to_string()));
    let (tmux, caller) = monitor_rewriting(true, "preview", &file, "", "", rewrite);
    let seen = run(
        &tmux,
        &caller,
        "pane_wait_for",
        json!({ "pattern": "is here", "timeout_seconds": 120 }),
    )
    .await
    .unwrap();
    assert_eq!(seen["line"], "it is here");

    let gone = dir.0.join("never.md").display().to_string();
    let (tmux, caller) = monitor(true, "preview", &gone, "");
    let err = run(
        &tmux,
        &caller,
        "pane_wait_for",
        json!({ "pattern": "anything", "timeout_seconds": 1 }),
    )
    .await
    .unwrap_err();
    assert!(err.contains("never.md"), "{err}");
}

/// The file is read again on each poll: it changes after the first read,
/// and the wait ends on what it was changed to.
#[tokio::test]
async fn a_wait_on_a_page_sees_the_file_change() {
    let dir = Folder::new();
    let file = dir.write("status.md", "building");
    let rewrite = Some((file.clone(), "status: done\n".to_string()));
    let (tmux, caller) = monitor_rewriting(true, "preview", &file, "", "", rewrite);
    let seen = run(
        &tmux,
        &caller,
        "pane_wait_for",
        json!({ "pane": "%3", "pattern": "^status: done$", "timeout_seconds": 120 }),
    )
    .await
    .unwrap();
    assert_eq!(seen["line"], "status: done");

    let err = run(
        &tmux,
        &caller,
        "pane_wait_for",
        json!({ "pattern": "never written", "timeout_seconds": 1 }),
    )
    .await
    .unwrap_err();
    assert!(err.contains("status: done"), "{err}");
}
