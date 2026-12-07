//! A `hidden` window keeps the size its maker gave it: the client-size pass
//! sizes every other window, and never this one.

use super::tests::{core, marked, response, sent};
use crate::constants::tmux_formats::{PaneColumn, RowBuilder, TmuxList, WindowColumn};
use crate::control_mode::state::{LIST_BEGIN_MARKER, LIST_END_MARKER};

#[test]
fn a_client_size_resizes_the_tab_and_never_a_hidden_window() {
    let (mut core, now) = core("app");
    let window = |id: &str, index: u32, kind: &str| {
        RowBuilder::<WindowColumn>::new()
            .set(WindowColumn::WindowId, id)
            .set(WindowColumn::Index, index)
            .set(WindowColumn::Active, u8::from(index == 0))
            .set(WindowColumn::WindowType, kind)
            .set(WindowColumn::Zoomed, 0)
            .set(WindowColumn::Name, kind)
            .build()
    };
    // The tab's pane at the viewport's old size; the hidden one at the
    // twice-the-slot size a plugin gave its window.
    let pane = |id: &str, window: &str, (cols, rows): (u32, u32)| {
        RowBuilder::<PaneColumn>::new()
            .set(PaneColumn::PaneId, id)
            .set(PaneColumn::Width, cols)
            .set(PaneColumn::Height, rows)
            .set(PaneColumn::Active, 1)
            .set(PaneColumn::WindowId, window)
            .build()
    };
    let panes = [pane("%0", "@0", (200, 50)), pane("%5", "@1", (160, 48))].join("\n");
    let windows = [window("@0", 0, "tab"), window("@1", 1, "hidden")].join("\n");
    for event in [
        marked(&core, LIST_BEGIN_MARKER, TmuxList::Panes.name()),
        response(&panes),
        marked(&core, LIST_END_MARKER, ""),
        marked(&core, LIST_BEGIN_MARKER, TmuxList::Windows.name()),
        response(&windows),
        marked(&core, LIST_END_MARKER, ""),
    ] {
        core.step(event, now);
    }

    let actions = core.set_client_size(120, 40);
    assert_eq!(sent(&actions), ["resizew -t @0 -x 120 -y 40"]);
}
