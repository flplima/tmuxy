//! A sidebar's picked panel through a save and a restore.

use std::collections::HashMap;

use super::tests_capture::{joined, window_line};
use super::*;
use crate::ids::test_ids::pid;

const PANEL_TAG: &str = tmux_options::SIDEBAR_PANEL;

/// A session with a left column, its window printed as `list-windows` does
/// with `panel` as the column's pick (empty for none).
fn saved_with_panel(panel: &str) -> Snapshot {
    // id, index, active, type, parent, the other options, the pick, layout, name.
    let mut fields = vec!["@2", "1", "0", "sidebar-left", ""];
    fields.extend([""; WINDOW_OPTION_NAMES.len() - 1]);
    fields.extend([panel, "bd23%2C30x27%2C0%2C0%2C6", "__sidebar-left"]);
    let column = fields.join(",");
    let windows = parse_windows(&format!(
        "{}\n{column}",
        window_line("@1", 0, true, "", "", "a1b2%2C80x24%2C0%2C0%2C5", "main")
    ));
    let panes =
        parse_panes("%5,@1,0,1,100,/dev/ttys001,/tmp,,,,\n%6,@2,0,1,200,/dev/ttys002,/tmp,,,,");
    let mut commands = HashMap::new();
    // What the column's pane runs while a `pane` panel shows: the panel's
    // program, which the client starts again, never the snapshot.
    commands.insert(pid("%6"), vec!["htop".to_string()]);
    let snapshot = assemble("s", 1, windows, panes, &commands);
    let json = serde_json::to_string(&snapshot).unwrap();
    parse(&json).unwrap()
}

fn panel_lines(snapshot: &Snapshot) -> Vec<String> {
    joined(&plan(snapshot, &RestoreOptions::default()))
        .into_iter()
        .filter(|l| l.contains(PANEL_TAG))
        .collect()
}

#[test]
fn the_picked_panel_is_saved_and_put_back_on_its_column() {
    let snapshot = saved_with_panel("user.git-log");
    let column = &snapshot.windows[1];
    assert_eq!(column.options[PANEL_TAG], "user.git-log");
    assert_eq!(
        panel_lines(&snapshot),
        ["run: set-option -w -t s:1 @tmuxy-sidebar-panel user.git-log"]
    );
    // One pane, running the column's own widget: the panel's program is not
    // restored as a pane of its own.
    assert_eq!(column.panes.len(), 1);
    assert_eq!(column.panes[0].command, None);
    assert_eq!(
        column.panes[0].restore_command.as_deref(),
        Some(LEFT_SIDEBAR_WIDGET)
    );
    assert!(!snapshot.windows[0].options.contains_key(PANEL_TAG));
}

/// A pick the tag was given by hand, comma and all, keeps the window in the
/// record rather than dropping it.
#[test]
fn a_pick_with_a_comma_keeps_its_window() {
    let snapshot = saved_with_panel("user.a%2Cb");
    assert_eq!(snapshot.windows.len(), 2);
    assert_eq!(snapshot.windows[1].options[PANEL_TAG], "user.a,b");
}

/// A snapshot written before the pick was saved restores as it always did:
/// no tag, so the column shows its first panel.
#[test]
fn a_snapshot_without_the_pick_restores_its_column_as_before() {
    let old = r#"{
        "version": 1,
        "session": "s",
        "saved_at": 1,
        "windows": [
            {"index": 0, "name": "main", "active": true, "layout": "",
             "panes": [{"index": 0, "active": true, "cwd": "/tmp"}]},
            {"index": 1, "name": "__sidebar-left", "active": false, "layout": "",
             "window_type": "sidebar-left",
             "options": {"@tmuxy-sidebar-cols": "30"},
             "panes": [{"index": 0, "active": true, "cwd": "/tmp",
                        "restore_command": "$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-tree"}]}
        ]
    }"#;
    let snapshot = parse(old).unwrap();
    assert!(panel_lines(&snapshot).is_empty());
    let unpicked = saved_with_panel("");
    assert!(!unpicked.windows[1].options.contains_key(PANEL_TAG));
}

/// A pick naming a panel the layout no longer has is put back as it was:
/// the restore does not read the layout, and the client shows the area's
/// first panel for an id it does not know (`shownPanel`), with no error.
#[test]
fn a_pick_the_layout_no_longer_has_restores_without_failing() {
    let snapshot = saved_with_panel("user.gone");
    let lines = joined(&plan(&snapshot, &RestoreOptions::default()));
    assert!(lines.contains(&"run: set-option -w -t s:1 @tmuxy-sidebar-panel user.gone".into()));
    assert!(
        !lines
            .iter()
            .any(|l| l.contains("gone") && !l.contains(PANEL_TAG)),
        "nothing else is made for it: {lines:?}"
    );
}

/// A client takes a column over the moment its window turns into a sidebar:
/// it reads the pick and brings a `pane` panel's pane into the window. So
/// the type is the restore's last word on the column, after its pick, its
/// other tags, the widget typed into its pane and its focus; a step that
/// came later would land on whatever pane the client put there, and a pick
/// that came later would be read as the first panel's.
#[test]
fn a_sidebar_turns_into_one_only_once_the_restore_is_done_with_it() {
    let lines = joined(&plan(
        &saved_with_panel("user.job"),
        &RestoreOptions::default(),
    ));
    let typed = format!(
        "run: set-option -w -t s:1 {} sidebar-left",
        tmux_options::WINDOW_TYPE
    );
    let at = lines
        .iter()
        .position(|l| *l == typed)
        .unwrap_or_else(|| panic!("the column is made a sidebar: {lines:?}"));
    let touches_column = |l: &String| l.contains(" s:1 ") || l.contains(" s:1.");
    let last_touch = lines
        .iter()
        .rposition(|l| touches_column(l) && *l != typed)
        .unwrap();
    assert!(
        last_touch < at,
        "`{}` comes after the column is a sidebar: {lines:?}",
        lines[last_touch]
    );
    assert!(lines[..at].iter().any(|l| l.contains(PANEL_TAG)));
    assert!(lines[..at]
        .iter()
        .any(|l| l.contains(LEFT_SIDEBAR_WIDGET) && l.contains("s:1.0")));
}
