//! `tmuxy pane capture` on a page, against a pane that answers like tmux:
//! the file as written, the `--json` fields, and the exit code of each end.

use std::path::PathBuf;

use super::*;
use tmuxy_core::ask::Argv;
use tmuxy_core::CommandError;

/// Pane `%3`, whose options are `.0`, tab-separated; a pane `%9` is gone.
struct Fake(String);

impl ask::Tmux for Fake {
    async fn read(&self, argv: Argv) -> Result<String, CommandError> {
        if argv.iter().any(|a| a == "%9") {
            return Err(CommandError::tmux("can't find pane: %9"));
        }
        Ok(format!("%3\t{}", self.0))
    }

    async fn mutate(&self, _: Vec<Argv>) -> Result<(), CommandError> {
        Ok(())
    }
}

fn folder(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "tmuxy-page-capture-{tag}-{}-{}",
        std::process::id(),
        tmuxy_core::random::token()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

async fn capture(read: String, target: &str, json: bool) -> Result<Rendered, (i32, String)> {
    let args = PageCaptureArgs {
        target: target.into(),
        json,
    };
    go(&Fake(read), &args).await
}

#[tokio::test]
async fn a_page_prints_its_file_as_written() {
    let dir = folder("text");
    let file = dir.join("report.md");
    std::fs::write(&file, "# Report\n<b>x</b>").unwrap();
    let read = format!("preview\t{}\t\t\t/tmp/sock", file.display());
    let out = capture(read, "%3", false).await.unwrap();
    assert_eq!((out.code, out.stdout.as_str()), (0, "# Report\n<b>x</b>"));
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn json_is_the_terminals_shape_and_the_pages_fields() {
    let dir = folder("json");
    let file = dir.join("board.html");
    let data = dir.join("board.json");
    std::fs::write(&file, "<p>hi</p>").unwrap();
    std::fs::write(&data, r#"{"n":1}"#).unwrap();
    let read = format!(
        "preview\t{}\t{}\t\t/tmp/sock",
        file.display(),
        data.display()
    );
    let out = capture(read, "%3", true).await.unwrap();
    let json: serde_json::Value = serde_json::from_str(&out.stdout).unwrap();
    assert_eq!(
        json,
        serde_json::json!({
            "content": "<p>hi</p>",
            "format": "text",
            "paneId": "%3",
            "widget": "preview",
            "file": file.to_string_lossy(),
            "kind": "html",
            "dataFile": data.to_string_lossy(),
            "data": {"n": 1},
        })
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn a_page_a_plugin_opened_a_file_in_names_the_file_as_source() {
    let dir = folder("source");
    let file = dir.join("table.html");
    std::fs::write(&file, "<p>").unwrap();
    let read = format!("preview\t{}\t\t/work/rows.csv\t/tmp/sock", file.display());
    let out = capture(read, "%3", true).await.unwrap();
    let json: serde_json::Value = serde_json::from_str(&out.stdout).unwrap();
    assert_eq!(json["source"], "/work/rows.csv");

    let relative = format!("preview\t{}\t\trows.csv\t/tmp/sock", file.display());
    let out = capture(relative, "%3", true).await.unwrap();
    let json: serde_json::Value = serde_json::from_str(&out.stdout).unwrap();
    assert!(json.get("source").is_none(), "only an absolute path is one");
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn a_page_with_no_data_that_parses_leaves_data_out() {
    let dir = folder("nodata");
    let file = dir.join("a.html");
    let data = dir.join("a.json");
    std::fs::write(&file, "<p>").unwrap();
    std::fs::write(&data, "nope").unwrap();
    let read = format!(
        "preview\t{}\t{}\t\t/tmp/sock",
        file.display(),
        data.display()
    );
    let out = capture(read, "%3", true).await.unwrap();
    let json: serde_json::Value = serde_json::from_str(&out.stdout).unwrap();
    assert_eq!(json["dataFile"], data.to_string_lossy().as_ref());
    assert!(json.get("data").is_none());
    std::fs::remove_dir_all(dir).unwrap();
}

#[tokio::test]
async fn a_file_that_cannot_be_shown_fails_with_the_reason() {
    let read = "preview\t/nonexistent/page.md\t\t\t/tmp/sock".to_string();
    let (code, message) = capture(read, "%3", false).await.unwrap_err();
    assert_eq!(code, EXIT_FAILED);
    assert!(message.contains("/nonexistent/page.md"), "{message}");
}

#[tokio::test]
async fn a_pane_that_is_no_page_or_is_gone_is_refused() {
    let (code, message) = capture("\t\t\t\t/tmp/sock".into(), "%3", false)
        .await
        .unwrap_err();
    assert_eq!((code, message.as_str()), (EXIT_FAILED, "%3 shows no page"));
    let (code, _) = capture(String::new(), "%9", false).await.unwrap_err();
    assert_eq!(code, EXIT_TARGET);
    let (code, _) = capture(String::new(), "main", false).await.unwrap_err();
    assert_eq!(code, EXIT_USAGE);
}

#[test]
fn a_failure_is_one_json_object_under_json() {
    let out = failure(true, 1, "no");
    assert_eq!(out.stdout, "{\"ok\":false,\"error\":\"no\",\"code\":1}\n");
    assert_eq!(failure(false, 1, "no").stderr, "Error: no\n");
}
