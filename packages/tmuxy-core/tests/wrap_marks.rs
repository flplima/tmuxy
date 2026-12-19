//! A row says whether it soft-wrapped, as tmux has it, on every path a
//! client copies rows from.
//!
//! A rule as wide as the pane and then a newline ends its line; a path
//! longer than the pane runs on into the next row. Both rows reach the last
//! column, so their length cannot tell them apart. The first screen a client
//! gets is a `capture-pane` written into the pane's emulator, the history
//! copy mode reads is another, and output after that goes through the
//! emulator alone: each is held here against a real tmux.
//!
//! Needs a `tmux` binary; the socket name is unique per process.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tmuxy_core::host::scrollback_cells;
use tmuxy_core::{PaneId, TerminalLine};

mod common;

const RULE: &str = "====================";
const PATH_HEAD: &str = "/srv/data/archive/20";

/// On a 20-column pane: the scene twice, the first copy pushed into the
/// history, then, once a key arrives, a third copy printed live.
const SCENE: &str = "\
show() { printf '%s\\n' ==================== \"$1\" /srv/data/archive/2024/q3-report.csv; }
show NEXT_LINE; seq 1 12; show NEXT_LINE; printf CAPTURED
read x
show LIVE_LINE; printf DONE
sleep 60";

fn text(row: &TerminalLine) -> String {
    row.iter().map(|c| c.char.as_str()).collect()
}

fn mark(row: &TerminalLine) -> Option<bool> {
    row.last().and_then(|c| c.wrapped)
}

/// The marks of the rule and of the path's first row, the last of each
/// on the screen.
fn screen_marks(content: &[TerminalLine], next: &str) -> (Option<bool>, Option<bool>) {
    let row = |wanted: &str| {
        content
            .iter()
            .rposition(|r| text(r) == wanted)
            .unwrap_or_else(|| {
                panic!(
                    "no {wanted} in {:?}",
                    content.iter().map(text).collect::<Vec<_>>()
                )
            })
    };
    let rule = row(next) - 1;
    assert_eq!(text(&content[rule]), RULE, "{content:?}");
    (mark(&content[rule]), mark(&content[row(PATH_HEAD)]))
}

async fn content_holding(monitor: &common::Monitor, word: &str) -> Vec<TerminalLine> {
    common::wait_until(word, Duration::from_secs(10), || async {
        monitor.state().await.panes[0]
            .content
            .iter()
            .any(|r| text(r).contains(word))
    })
    .await;
    monitor.state().await.panes[0].content.to_vec()
}

#[tokio::test]
async fn a_full_width_line_ends_and_a_long_one_runs_on_in_every_copy_path() {
    let server = common::ScratchServer::process_wide("wrap-marks");
    common::tmux(&[
        "new-session",
        "-d",
        "-s",
        "app",
        "-x",
        "20",
        "-y",
        "10",
        SCENE,
    ])
    .unwrap();
    common::wait_until("the scene", Duration::from_secs(20), || async {
        common::tmux(&["capture-pane", "-p", "-t", "app"]).is_ok_and(|s| s.contains("CAPTURED"))
    })
    .await;

    let monitor = server.attach("app", false).await;
    let pane: PaneId = monitor.state().await.panes[0].tmux_id.clone();
    // The attach sizes the window to its own grid, where the path fits on a
    // row; a client's size brings it back, and tmux wraps the path again.
    monitor.ask("resizew -t app -x 20 -y 10").await;

    // The screen after it: tmux's capture, written into the emulator.
    content_holding(&monitor, PATH_HEAD).await;
    let captured = content_holding(&monitor, "CAPTURED").await;
    assert_eq!(
        screen_marks(&captured, "NEXT_LINE"),
        (Some(false), Some(true))
    );

    // Output after it: the emulator's own flag.
    monitor.ask(&format!("send-keys -t {pane} Enter")).await;
    let live = content_holding(&monitor, "DONE").await;
    assert_eq!(screen_marks(&live, "LIVE_LINE"), (Some(false), Some(true)));

    // The history, as copy mode reads it, its first copy of the scene above
    // the screen. A range that ends on a row still says whether it ran on.
    let all = scrollback_cells(&monitor.tx, &pane, i64::from(i32::MIN), 9)
        .await
        .unwrap();
    let history = i64::from(all.history_size);
    let line_of = |wanted: &str| {
        let row = all.cells.iter().position(|r| text(r) == wanted).unwrap();
        i64::try_from(row).unwrap() - history
    };
    let rule = line_of(RULE);
    let path = line_of(PATH_HEAD);
    assert!(path < 0, "the first scene is in the history");
    for (line, expected) in [(rule, Some(false)), (path, Some(true))] {
        let range = scrollback_cells(&monitor.tx, &pane, line, line)
            .await
            .unwrap();
        assert_eq!(range.cells.len(), 1, "the row after the range is not kept");
        assert_eq!(mark(&range.cells[0]), expected, "line {line}");
    }
    assert_eq!(monitor.errors(), Vec::<String>::new());
}
