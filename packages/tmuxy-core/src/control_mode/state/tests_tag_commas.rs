//! A `@tmuxy-*` option is anything's to write, from inside a pane: a comma
//! in one keeps its pane or window, and reads back as written.

use super::tests::*;
use super::*;
use crate::constants::tmux_formats::{PaneColumn, TmuxList, WindowColumn};

#[test]
fn a_comma_in_a_pane_tag_keeps_the_pane_and_reads_back() {
    let mut agg = StateAggregator::new();
    let rows = [
        pane_row_builder("%1", "@0").build(),
        pane_row_builder("%2", "@0")
            .set(PaneColumn::Active, 0)
            .set(PaneColumn::PaneState, "working,really")
            .set(PaneColumn::Widget, "a,b")
            .build(),
    ]
    .join("\n");
    listed(&mut agg, TmuxList::Panes, &rows);

    assert!(agg.panes.contains_key("%1"));
    let pane = agg.panes.get("%2").expect("the tagged pane is kept");
    assert_eq!(pane.pane_state.as_deref(), Some("working,really"));
    assert_eq!(pane.pane_widget.as_deref(), Some("a,b"));
}

#[test]
fn a_comma_in_a_window_tag_keeps_the_window() {
    let mut agg = StateAggregator::new();
    let plain = [
        window_row("@0", 0, true, "one").build(),
        window_row("@1", 1, false, "two").build(),
    ]
    .join("\n");
    listed(&mut agg, TmuxList::Windows, &plain);
    assert_eq!(agg.windows.len(), 2);

    let tagged = [
        window_row("@0", 0, true, "one").build(),
        window_row("@1", 1, false, "two")
            .set(WindowColumn::FloatWidth, "80,5")
            .set(WindowColumn::FloatBg, "a,b")
            .build(),
    ]
    .join("\n");
    listed(&mut agg, TmuxList::Windows, &tagged);

    assert_eq!(agg.windows.len(), 2, "the tagged window is kept");
    let window = agg.windows.get("@1").expect("window parsed");
    assert_eq!(window.float_width, None, "not a number");
    assert_eq!(window.float_bg.as_deref(), Some("a,b"));
}
