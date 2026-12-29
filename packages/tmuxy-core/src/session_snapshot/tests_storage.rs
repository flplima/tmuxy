use std::collections::HashMap;

use super::tests_capture::{fixture, joined, window_line};
use super::*;
use crate::ids::test_ids::pid;

#[test]
fn restoring_onto_an_existing_session_renames_window_zero_instead_of_creating() {
    let lines = joined(&plan(
        &fixture(),
        &RestoreOptions {
            onto_existing_window: true,
            ..Default::default()
        },
    ));
    assert!(!lines.iter().any(|l| l.starts_with("run: new-session")));
    assert_eq!(lines[0], "run: rename-window -t work:0 -- main");
    // With `base-index 1` the placeholder sits at 1 and must be moved to
    // the snapshot's first index — the failure the first real restore hit.
    let based = joined(&plan(
        &fixture(),
        &RestoreOptions {
            onto_existing_window: true,
            existing_window_index: Some(1),
            ..Default::default()
        },
    ));
    assert_eq!(based[0], "run: rename-window -t work:1 -- main");
    assert_eq!(based[1], "run: move-window -s work:1 -t work:0");
    assert!(
        !lines.iter().any(|l| l.starts_with("run: move-window")),
        "the first window is at 0 already"
    );
    let snap = fixture();
    let (name, cwd) = snap.first_window_hint("/home/x").unwrap();
    assert_eq!(name, "main");
    assert_eq!(cwd, "/tmp");
}

/// The restore-on-start path: the first window `new-session -A` makes, then
/// the rename onto it. A saved name or folder is text a program chose, and
/// tmux expands both as formats, so each `#` goes doubled: `#(…)` would run.
#[test]
fn a_restore_on_start_hands_a_saved_name_and_folder_to_tmux_as_text() {
    let mut snapshot = fixture();
    snapshot.windows[0].name = "#(touch x)".into();
    let lines = joined(&plan(
        &snapshot,
        &RestoreOptions {
            onto_existing_window: true,
            ..Default::default()
        },
    ));
    assert_eq!(lines[0], "run: rename-window -t work:0 -- ##(touch x)");
    let first = ("#(touch x)".to_string(), "/w/a#Sb".to_string());
    assert_eq!(
        crate::control_mode::new_session_flags("work", None, Some(&first)),
        ["-s", "work", "-n", "##(touch x)", "-c", "/w/a##Sb"]
    );
}

#[test]
fn a_delta_is_structural_when_the_shape_moves_not_when_output_arrives() {
    let mut d = crate::TmuxDelta {
        seq: 1,
        session_name: None,
        panes: None,
        windows: None,
        new_panes: None,
        new_windows: None,
        active_window_id: None,
        active_pane_id: None,
        focus_request: None,
        plugins_rev: None,
        theme_rev: None,
        focus_rev: None,
        cell_px: None,
        total_width: None,
        total_height: None,
    };
    assert!(!is_structural(&d));
    let mut panes = std::collections::HashMap::new();
    panes.insert(
        pid("%1"),
        Some(crate::PaneDelta {
            content: Some(Default::default()),
            ..Default::default()
        }),
    );
    d.panes = Some(panes.clone());
    assert!(!is_structural(&d), "output alone is not a shape change");
    panes.insert(pid("%2"), None);
    d.panes = Some(panes);
    assert!(is_structural(&d), "a pane going away is");
    d.panes = None;
    d.active_pane_id = Some(Some(pid("%1")));
    assert!(is_structural(&d));
}

#[test]
fn focus_is_restored_last() {
    let lines = joined(&plan(&fixture(), &RestoreOptions::default()));
    assert_eq!(lines.last().unwrap(), "run: select-window -t work:2");
    assert!(lines.contains(&"run: select-pane -t work:0.1".to_string()));
}

#[tokio::test]
async fn apply_feeds_an_answer_into_the_next_step() {
    let mut seen = Vec::new();
    apply(&fixture(), &RestoreOptions::default(), |argv| {
        seen.push(argv.join(" "));
        std::future::ready(Ok(if argv[0] == "split-window" {
            "%9\n".into()
        } else if argv[0] == "display-message" {
            "@7\n".into()
        } else {
            String::new()
        }))
    })
    .await
    .unwrap();
    assert!(seen.contains(&"break-pane -d -s %9 -t work:2 -n notes".to_string()));
    assert!(seen.contains(&"set-option -w -t work:2 @tmuxy-float-parent @7".to_string()));
}

#[tokio::test]
async fn apply_stops_at_the_first_failure() {
    let result = apply(&fixture(), &RestoreOptions::default(), |argv| {
        std::future::ready(if argv[0] == "new-session" {
            Err(crate::TmuxError::other("no"))
        } else {
            Ok(String::new())
        })
    })
    .await;
    assert_eq!(result.unwrap_err().to_string(), "tmux error: no");
}

/// Records that do not parse (tmux answering in a shape the parser no longer
/// reads) are no snapshot at all, never an empty one written over the last.
#[tokio::test]
async fn a_capture_that_reads_back_no_window_is_refused() {
    let taken = take("work", |argv| {
        std::future::ready(Ok(match argv[0].as_str() {
            "list-windows" => "a,record,of,another,shape\n".to_string(),
            _ => String::new(),
        }))
    })
    .await;
    assert!(taken.is_err());
}

#[tokio::test]
async fn parse_and_apply_refuse_unsafe_session_names() {
    for bad in ["-bad", "a:b", "a\nb", "../escape"] {
        let json = format!(
            "{{\"version\":{SNAPSHOT_VERSION},\"session\":{},\"saved_at\":1,\"windows\":[]}}",
            serde_json::to_string(bad).unwrap()
        );
        assert!(
            matches!(parse(&json), Err(SnapshotError::Unreadable(_))),
            "{bad:?} should fail parse"
        );
        let mut snap = fixture();
        snap.session = bad.to_string();
        let res = apply(&snap, &RestoreOptions::default(), |_| {
            std::future::ready(Ok(String::new()))
        })
        .await;
        assert!(res.is_err(), "{bad:?} should fail apply");
    }
}

#[test]
fn assemble_ties_panes_to_windows_and_parents_to_indices() {
    let windows = parse_windows(
        &[
            window_line("@1", 0, true, "", "", "l0", "main"),
            window_line("@3", 2, false, "float", "@1", "l2", "f"),
        ]
        .join("\n"),
    );
    let panes = parse_panes("%5,@1,0,1,1,/dev/ttys1,/a,,,,\n%6,@3,0,1,2,/dev/ttys2,/b,,g1,,\n%4,@1,1,0,3,/dev/ttys3,/c,,,,");
    let mut commands = HashMap::new();
    commands.insert(pid("%5"), vec!["vim".to_string()]);
    let snap = assemble("work", 7, windows, panes, &commands);
    assert_eq!(snap.windows.len(), 2);
    assert_eq!(
        snap.windows[0]
            .panes
            .iter()
            .map(|p| p.index)
            .collect::<Vec<_>>(),
        vec![0, 1]
    );
    assert_eq!(
        snap.windows[0].panes[0].command,
        Some(vec!["vim".to_string()])
    );
    assert_eq!(snap.windows[1].float_parent_index, Some(0));
    assert_eq!(snap.windows[1].panes[0].options["@tmuxy-group-id"], "g1");
}

#[test]
fn storage_writes_atomically_skips_identical_shapes_and_tolerates_a_bad_file() {
    let dir = std::env::temp_dir().join(format!("tmuxy-snap-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let snap = fixture();
    let first = write(&dir, &snap).unwrap();
    assert!(first.is_some());
    assert!(!std::fs::read_dir(&dir).unwrap().any(|e| e
        .unwrap()
        .file_name()
        .to_str()
        .unwrap()
        .ends_with(".tmp")));
    // Same shape, later clock: nothing written.
    let again = Snapshot {
        saved_at: snap.saved_at + 60,
        ..snap.clone()
    };
    assert_eq!(write(&dir, &again).unwrap(), None);
    assert_eq!(
        read_latest(&dir, "work").unwrap().unwrap().windows,
        snap.windows
    );
    assert_eq!(list(&dir), vec![("work".to_string(), snap.saved_at)]);
    // A truncated latest is an error the caller can read, not a panic.
    std::fs::write(dir.join("work.latest.json"), "{\"version\":1,\"sess").unwrap();
    assert!(matches!(
        read_latest(&dir, "work"),
        Err(SnapshotError::Unreadable(_))
    ));
    // A newer tmuxy's file is refused by version.
    std::fs::write(
        dir.join("work.latest.json"),
        format!(
            "{{\"version\":{},\"session\":\"work\",\"saved_at\":1,\"windows\":[]}}",
            SNAPSHOT_VERSION + 1
        ),
    )
    .unwrap();
    assert_eq!(
        read_latest(&dir, "work"),
        Err(SnapshotError::NewerVersion(SNAPSHOT_VERSION + 1))
    );
    assert_eq!(read_latest(&dir, "nobody").unwrap(), None);
    assert!(forget(&dir, "work") >= 2);
    assert_eq!(read_latest(&dir, "work").unwrap(), None);
    let _ = std::fs::remove_dir_all(&dir);
}

/// A busy afternoon leaves a file per save; what survives is the last
/// five, one per hour for the day, one per day for the month.
#[test]
fn pruning_thins_out_with_age() {
    let dir = std::env::temp_dir().join(format!("tmuxy-thin-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    // Half past the hour, so twenty minutes of saves stay in one hour.
    let now = 1_759_622_400u64 + 1800;
    let hour = 3600;
    let day = 86_400;
    // Twenty saves a minute apart in the last half hour…
    for i in 0..20u64 {
        std::fs::write(dir.join(snapshot_file_name("s", now - i * 60)), "{}").unwrap();
    }
    // …three in each of the five hours before…
    for h in 1..=5u64 {
        for m in 0..3u64 {
            std::fs::write(
                dir.join(snapshot_file_name("s", now - h * hour - m * 60)),
                "{}",
            )
            .unwrap();
        }
    }
    // …two on each of three earlier days, and one past the month.
    for d in 2..=4u64 {
        for m in 0..2u64 {
            std::fs::write(
                dir.join(snapshot_file_name("s", now - d * day - m * 60)),
                "{}",
            )
            .unwrap();
        }
    }
    std::fs::write(
        dir.join(snapshot_file_name("s", now - KEEP_FOR_SECS - day)),
        "{}",
    )
    .unwrap();
    prune(&dir, "s", now);
    let left: Vec<String> = dated_files(&dir, "s")
        .iter()
        .map(|f| f.file_name().unwrap().to_str().unwrap().to_string())
        .collect();
    // 5 newest (all in the current hour), then the newest of each of the
    // five hours before, then the newest of each of the three days.
    assert_eq!(left.len(), 5 + 5 + 3, "{left:?}");
    assert!(left.last().unwrap().contains(&stamp(now)));
    assert!(!left
        .iter()
        .any(|f| f.contains(&stamp(now - KEEP_FOR_SECS - day))));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn pruning_keeps_five_however_old_and_everything_recent() {
    let dir = std::env::temp_dir().join(format!("tmuxy-prune-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let now = 1_759_622_400u64;
    let old = now - KEEP_FOR_SECS - 10;
    for i in 0..8u64 {
        std::fs::write(dir.join(snapshot_file_name("s", old + i)), "{}").unwrap();
    }
    std::fs::write(dir.join(snapshot_file_name("s", now)), "{}").unwrap();
    prune(&dir, "s", now);
    let left = dated_files(&dir, "s");
    assert_eq!(left.len(), KEEP_AT_LEAST, "{left:?}");
    assert!(left.last().unwrap().to_str().unwrap().contains(&stamp(now)));
    let _ = std::fs::remove_dir_all(&dir);
}

/// A window's name and a pane's command come back from a file, and either
/// may start with a dash. Each goes after `--`, where tmux reads it as the
/// operand it is: before, `rename-window -t work:0 -1` was "unknown flag -1".
#[test]
fn a_name_or_command_that_starts_with_a_dash_comes_back_as_itself() {
    let mut snapshot = fixture();
    snapshot.windows[0].name = "-1".into();
    snapshot.windows[0].panes[1].restore_command = Some("-x --help".into());
    let steps = plan(
        &snapshot,
        &RestoreOptions {
            onto_existing_window: true,
            run: true,
            ..Default::default()
        },
    );
    let reads: Vec<(String, Vec<String>)> = steps
        .iter()
        .filter_map(|step| match step {
            Step::Run(argv) => Some(argv),
            Step::Ask { .. } => None,
        })
        .filter(|argv| {
            matches!(
                argv.first().map(String::as_str),
                Some("rename-window" | "send-keys" | "select-layout")
            )
        })
        .flat_map(|argv| crate::argv::as_tmux_reads(argv).unwrap())
        .collect();
    assert!(
        reads.contains(&("rename-window".into(), vec!["-1".into()])),
        "{reads:?}"
    );
    assert!(
        reads.contains(&("send-keys".into(), vec!["-x --help".into()])),
        "{reads:?}"
    );
}

/// A snapshot an older tmuxy saved of a stack: its folded rows come back, so
/// its mark has to as well, after them, for the monitor to open them.
#[test]
fn an_old_stack_comes_back_with_its_mark_behind_its_layout() {
    let mut snapshot = fixture();
    snapshot.windows[0]
        .options
        .insert(tmux_options::LEGACY_STACK.into(), "1".into());
    let lines = joined(&plan(&snapshot, &RestoreOptions::default()));
    let at = |start: &str| lines.iter().position(|l| l.starts_with(start)).unwrap();
    assert!(
        at("run: select-layout -t work:0 ")
            < at("run: set-option -w -t work:0 @tmuxy-collapsible 1"),
        "{lines:#?}"
    );
}
