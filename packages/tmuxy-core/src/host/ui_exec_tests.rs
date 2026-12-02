//! The `exec` runner on a paused clock with a scripted command, and once
//! with a real process for the kill at `timeout`.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::{BTreeMap, VecDeque};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::sync::watch;

use super::*;
use crate::ui_layout::{parse, resolve, Layer, Origin};

/// What each run does, in turn: print this after this long, or fail.
type Step = (Duration, Result<String, String>);

struct Script {
    steps: Mutex<VecDeque<Step>>,
    started: AtomicUsize,
    running: AtomicUsize,
    most_at_once: AtomicUsize,
    /// The paused clock as the test last moved it; a slow step ends once it
    /// passes the step's end.
    clock: watch::Sender<tokio::time::Instant>,
}

struct Scripted(Arc<Script>);

impl Runner for Scripted {
    fn run(&self, _spec: &ExecSpec) -> RunFuture {
        let script = Arc::clone(&self.0);
        Box::pin(async move {
            script.started.fetch_add(1, Ordering::SeqCst);
            let now = script.running.fetch_add(1, Ordering::SeqCst) + 1;
            script.most_at_once.fetch_max(now, Ordering::SeqCst);
            let step = script.steps.lock().unwrap().pop_front();
            let (wait, result) = step.unwrap_or((Duration::ZERO, Err("no more steps".to_string())));
            if !wait.is_zero() {
                let end = tokio::time::Instant::now() + wait;
                let mut clock = script.clock.subscribe();
                let _ = clock.wait_for(|now| *now >= end).await;
            }
            script.running.fetch_sub(1, Ordering::SeqCst);
            result
        })
    }
}

fn spec(interval: u64, timeout: u64) -> ExecSpec {
    ExecSpec {
        id: "user.x".to_string(),
        argv: vec!["x".to_string()],
        cwd: PathBuf::from("/"),
        env: Vec::new(),
        interval: Duration::from_secs(interval),
        timeout: Duration::from_secs(timeout),
        output: Output::Value,
    }
}

struct Rig {
    board: Arc<Board>,
    script: Arc<Script>,
    attached: watch::Sender<bool>,
    changes: Arc<Mutex<Vec<bool>>>,
    scheduler: Scheduler,
}

fn rig(steps: Vec<Step>, attached: bool) -> Rig {
    let board = Arc::new(Board::default());
    let script = Arc::new(Script {
        steps: Mutex::new(steps.into()),
        started: AtomicUsize::new(0),
        running: AtomicUsize::new(0),
        most_at_once: AtomicUsize::new(0),
        clock: watch::channel(tokio::time::Instant::now()).0,
    });
    let (attached, rx) = watch::channel(attached);
    let changes = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&changes);
    let scheduler = Scheduler::new(
        Arc::clone(&board),
        Arc::new(Scripted(Arc::clone(&script))),
        rx,
        Arc::new(move |changed| seen.lock().unwrap().push(changed)),
    );
    Rig {
        board,
        script,
        attached,
        changes,
        scheduler,
    }
}

fn ok(text: &str) -> Step {
    (Duration::ZERO, Ok(text.to_string()))
}

fn shown(board: &Board) -> Option<String> {
    board.values().get("user.x").map(|value| value.text.clone())
}

async fn settle() {
    for _ in 0..20 {
        tokio::task::yield_now().await;
    }
}

impl Rig {
    /// Let the spawned tasks run up to now, then move the paused clock by
    /// `secs`, a second at a time, so every timer and slow step due on the way
    /// fires in order.
    async fn advance(&self, secs: u64) {
        settle().await;
        for _ in 0..secs {
            tokio::time::advance(Duration::from_secs(1)).await;
            settle().await;
            self.script.clock.send_replace(tokio::time::Instant::now());
            settle().await;
        }
    }
}

#[tokio::test(start_paused = true)]
async fn runs_on_its_interval_and_reports_only_changes() {
    let mut rig = rig(vec![ok("a"), ok("a"), ok("b")], true);
    rig.scheduler.sync(vec![spec(5, 2)]);
    rig.advance(0).await;
    assert_eq!(shown(&rig.board).as_deref(), Some("a"));
    rig.advance(4).await;
    assert_eq!(
        rig.script.started.load(Ordering::SeqCst),
        1,
        "not before 5 s"
    );
    rig.advance(1).await;
    assert_eq!(rig.script.started.load(Ordering::SeqCst), 2);
    rig.advance(5).await;
    assert_eq!(shown(&rig.board).as_deref(), Some("b"));
    assert_eq!(*rig.changes.lock().unwrap(), vec![true, false, true]);
    assert_eq!(rig.board.runs()["user.x"].runs, 3);
}

#[tokio::test(start_paused = true)]
async fn zero_interval_runs_once() {
    let mut rig = rig(vec![ok("once")], true);
    rig.scheduler.sync(vec![spec(0, 2)]);
    rig.advance(60).await;
    assert_eq!(rig.script.started.load(Ordering::SeqCst), 1);
    assert_eq!(shown(&rig.board).as_deref(), Some("once"));
}

#[tokio::test(start_paused = true)]
async fn a_failure_or_a_timeout_keeps_the_last_value_and_counts() {
    let slow = (Duration::from_secs(10), Ok("late".to_string()));
    let failed = (Duration::ZERO, Err("exit status: 1".to_string()));
    let mut rig = rig(vec![ok("good"), failed, slow, ok("{\"text\": ")], true);
    rig.scheduler.sync(vec![spec(1, 2)]);
    rig.advance(0).await;
    for _ in 0..6 {
        rig.advance(1).await;
    }
    assert_eq!(shown(&rig.board).as_deref(), Some("good"));
    let run = &rig.board.runs()["user.x"];
    assert!(run.failures >= 3, "{run:?}");
    assert_eq!(run.runs, run.failures + 1, "{run:?}");
}

#[tokio::test(start_paused = true)]
async fn a_slow_run_is_never_overlapped_by_the_next() {
    let slow = (Duration::from_secs(3), Ok("x".to_string()));
    let mut rig = rig(vec![slow.clone(), slow.clone(), slow], true);
    rig.scheduler.sync(vec![spec(1, 5)]);
    for _ in 0..12 {
        rig.advance(1).await;
    }
    assert_eq!(rig.script.most_at_once.load(Ordering::SeqCst), 1);
    assert!(rig.script.started.load(Ordering::SeqCst) >= 3);
}

#[tokio::test(start_paused = true)]
async fn runs_only_while_a_client_is_attached() {
    let mut rig = rig(vec![ok("a")], false);
    rig.scheduler.sync(vec![spec(1, 2)]);
    rig.advance(10).await;
    assert_eq!(rig.script.started.load(Ordering::SeqCst), 0);
    rig.attached.send(true).unwrap();
    rig.advance(0).await;
    assert_eq!(rig.script.started.load(Ordering::SeqCst), 1);
    rig.attached.send(false).unwrap();
    rig.advance(10).await;
    assert_eq!(rig.script.started.load(Ordering::SeqCst), 1);
}

#[tokio::test(start_paused = true)]
async fn an_item_taken_out_of_the_layout_stops_and_its_value_goes() {
    let mut rig = rig(vec![ok("a")], true);
    rig.scheduler.sync(vec![spec(1, 2)]);
    rig.advance(0).await;
    assert!(shown(&rig.board).is_some());
    rig.scheduler.sync(Vec::new());
    let before = rig.script.started.load(Ordering::SeqCst);
    rig.advance(5).await;
    assert_eq!(rig.script.started.load(Ordering::SeqCst), before);
    assert_eq!(shown(&rig.board), None);
}

#[test]
fn a_pushed_value_shows_until_cleared_and_only_changes_report() {
    let board = Board::default();
    let value = |text: &str| ItemValue {
        text: text.to_string(),
        ..ItemValue::default()
    };
    let pushed = |pairs: &[(&str, &str)]| -> BTreeMap<String, ItemValue> {
        pairs
            .iter()
            .map(|(id, text)| (id.to_string(), value(text)))
            .collect()
    };
    assert!(board.apply_pushed(pushed(&[("user.a", "1")])));
    assert!(!board.apply_pushed(pushed(&[("user.a", "1")])));
    assert!(board.apply_pushed(pushed(&[("user.a", "2")])));
    assert_eq!(board.values()["user.a"].text, "2");
    assert_eq!(board.runs()["user.a"].source.as_deref(), Some("pushed"));
    assert!(board.apply_pushed(BTreeMap::new()));
    assert!(board.values().is_empty());
}

#[test]
fn a_run_after_a_push_wins_and_the_push_is_not_reapplied() {
    let board = Board::default();
    let pushed: BTreeMap<String, ItemValue> = [(
        "user.x".to_string(),
        ItemValue {
            text: "pushed".to_string(),
            ..ItemValue::default()
        },
    )]
    .into();
    board.apply_pushed(pushed.clone());
    board.record(
        "user.x",
        0,
        Duration::ZERO,
        Ok("ran".to_string()),
        Output::Value,
    );
    assert!(!board.apply_pushed(pushed));
    assert_eq!(board.values()["user.x"].text, "ran");
}

fn layout(text: &str) -> ResolvedLayout {
    let parsed = parse(text).unwrap();
    resolve(&[Layer {
        origin: Origin::User,
        file: parsed.file,
        lines: parsed.lines,
    }])
}

#[test]
fn only_placed_user_exec_items_run_with_their_defaults() {
    let resolved = layout(
        r#"
[areas."status.right"]
add = ["user.bat", "user.fast"]
[items."user.bat"]
kind = "exec"
exec = ["./bat.sh", "--short"]
[items."user.fast"]
kind = "exec"
exec = ["date"]
interval = 0
timeout = 0
[items."user.unplaced"]
kind = "exec"
exec = ["date"]
"#,
    );
    let specs = exec_specs(&resolved, Path::new("/cfg"), &|_, _| None);
    assert_eq!(specs.len(), 2);
    assert_eq!(specs[0].id, "user.bat");
    assert_eq!(specs[0].cwd, PathBuf::from("/cfg"));
    assert_eq!(specs[0].interval, Duration::from_secs(5));
    assert_eq!(specs[0].timeout, Duration::from_secs(2));
    assert_eq!(specs[1].interval, Duration::ZERO);
    assert_eq!(
        specs[1].timeout,
        Duration::from_secs(1),
        "a timeout is a second at least"
    );
    assert_eq!(
        program_path("./bat.sh", Path::new("/cfg")),
        PathBuf::from("/cfg/./bat.sh")
    );
    assert_eq!(
        program_path("date", Path::new("/cfg")),
        PathBuf::from("date")
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_real_process_runs_in_its_cwd_and_is_killed_at_its_timeout() {
    let dir = std::env::temp_dir().join(format!("tmuxy-exec-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("here.txt"), "from the cwd\n").unwrap();
    let run = |argv: &[&str], timeout: u64| {
        let spec = ExecSpec {
            id: "user.p".to_string(),
            argv: argv.iter().map(|s| s.to_string()).collect(),
            cwd: dir.clone(),
            env: Vec::new(),
            interval: Duration::ZERO,
            timeout: Duration::from_secs(timeout),
            output: Output::Value,
        };
        async move { tokio::time::timeout(spec.timeout, ProcessRunner.run(&spec)).await }
    };
    let read = run(&["cat", "here.txt"], 5).await.unwrap();
    assert_eq!(read.unwrap(), "from the cwd\n");
    let started = std::time::Instant::now();
    assert!(run(&["sleep", "30"], 1).await.is_err(), "timed out");
    assert!(started.elapsed() < Duration::from_secs(5));
    let failed = run(&["false"], 5).await.unwrap();
    assert!(failed.unwrap_err().contains("exit status"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_list_panel_runs_like_an_exec_item_and_reads_rows() {
    let resolved = layout(
        r#"
[areas."sidebar.left"]
add = ["user.git", "user.page"]
[items."user.git"]
kind = "panel"
view = "list"
exec = ["./git-rows.sh"]
interval = 10
[items."user.page"]
kind = "panel"
view = "pane"
exec = ["lazygit"]
"#,
    );
    let specs = exec_specs(&resolved, Path::new("/cfg"), &|_, _| None);
    assert_eq!(
        specs.len(),
        1,
        "a pane panel's exec is its program, not a run"
    );
    assert_eq!(specs[0].id, "user.git");
    assert_eq!(specs[0].output, Output::Rows);
    assert_eq!(specs[0].interval, Duration::from_secs(10));

    let board = Board::default();
    let rows = r#"[{"label": "main", "action": "core.tab.new"}]"#;
    assert!(board.record(
        "user.git",
        0,
        Duration::ZERO,
        Ok(rows.to_string()),
        Output::Rows
    ));
    let shown = board.values()["user.git"].rows.clone().unwrap();
    assert_eq!(shown[0].label, "main");
    assert_eq!(shown[0].action.as_deref(), Some("core.tab.new"));
    assert!(
        !board.record(
            "user.git",
            0,
            Duration::ZERO,
            Ok("not json".to_string()),
            Output::Rows
        ),
        "a run that prints no array keeps the last rows"
    );
    assert_eq!(board.runs()["user.git"].failures, 1);
    assert_eq!(board.values()["user.git"].rows.as_ref().unwrap().len(), 1);
}
