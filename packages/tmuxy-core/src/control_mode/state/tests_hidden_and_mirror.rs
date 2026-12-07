//! The two primitives a plugin builds a pane mirror from: a `hidden` window,
//! which tmuxy neither shows nor sizes, and `@tmuxy-pane-mirror`, read off
//! the `list-panes` row.

use super::tests::*;
use super::*;
use crate::constants::tmux_formats::{PaneColumn, WindowColumn};
use crate::ids::test_ids::{pid, wid};
use crate::{WindowId, WindowType};

#[test]
fn a_hidden_window_is_sized_by_no_one_and_drawn_without_a_border_row() {
    let mut agg = StateAggregator::new();
    agg.parse_list_windows_line(
        &window_row("@1", 0, true, "shell")
            .set(WindowColumn::WindowType, "tab")
            .build(),
    );
    agg.parse_list_windows_line(
        &window_row("@2", 1, false, "parked")
            .set(WindowColumn::WindowType, "hidden")
            .build(),
    );
    assert_eq!(
        agg.windows.get("@2").and_then(|w| w.window_type),
        Some(WindowType::Hidden)
    );

    let (mut viewport, sidebars, floats) = agg.window_ids_by_sizing();
    viewport.sort_by_key(WindowId::number);
    assert_eq!(
        viewport,
        vec![wid("@1")],
        "only the tab follows the viewport"
    );
    assert!(sidebars.is_empty() && floats.is_empty());

    let cmds = agg.window_setup_commands();
    assert!(
        cmds.contains(&"set-option -w -t @2 window-size manual".to_string()),
        "{cmds:?}"
    );
    assert!(
        cmds.contains(&"set-option -w -t @2 pane-border-status off".to_string()),
        "its pane is its whole window: {cmds:?}"
    );
}

#[test]
fn the_mirror_tag_is_read_when_it_names_a_pane_and_dropped_when_it_does_not() {
    let read = |value: &str| {
        let mut agg = StateAggregator::new();
        agg.parse_list_panes_line(
            &pane_row_builder("%9", "@1")
                .set(PaneColumn::Mirror, value)
                .build(),
        );
        agg.panes
            .get("%9")
            .expect("pane parsed")
            .pane_mirror
            .clone()
    };
    assert_eq!(read("%5"), Some(pid("%5")));
    assert_eq!(read(""), None, "unset");
    assert_eq!(read("five"), None, "not a pane id");
    assert_eq!(read("%5,%6"), None, "a comma shifts no field and is no id");
}

#[test]
fn the_mirror_reaches_the_client_and_its_unset_does_too() {
    let mut agg = StateAggregator::new();
    let row = |value: &str| {
        pane_row_builder("%9", "@1")
            .set(PaneColumn::Mirror, value)
            .build()
    };
    agg.parse_list_panes_line(&row("%5"));
    let before = agg
        .panes
        .get_mut("%9")
        .expect("parsed")
        .build_tmux_pane()
        .expect("placed");
    assert_eq!(before.pane_mirror, Some(pid("%5")));
    agg.parse_list_panes_line(&row(""));
    let after = agg
        .panes
        .get_mut("%9")
        .expect("parsed")
        .build_tmux_pane()
        .expect("placed");
    assert_eq!(after.pane_mirror, None);
}
