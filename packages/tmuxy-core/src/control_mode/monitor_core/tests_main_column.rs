//! An arrangement that moves panes by itself: the monitor sends the move as
//! one line under a reply of its own, and holds the window until it is in.

use super::tests::{core, marked, response, sent};
use super::*;
use crate::constants::tmux_formats::{PaneColumn, RowBuilder, TmuxList, WindowColumn};
use crate::control_mode::state::{
    LIST_BEGIN_MARKER, LIST_END_MARKER, REPLY_BEGIN_MARKER, REPLY_END_MARKER,
};

const SHAPED: &str = "80x24,0,0{50x24,0,0,1,29x24,51,0[29x11,51,0,2,29x12,51,12,3]}";
/// Reported between the swap and the layout of a move (tmux 3.8).
const HALFWAY: &str = "80x24,0,0{50x24,0,0,3,29x24,51,0[29x11,51,0,1,29x12,51,12,2]}";

fn layout(body: &str) -> ControlModeEvent {
    let layout = format!("{:04x},{body}", crate::layout::checksum(body));
    ControlModeEvent::LayoutChange {
        window_id: WindowId::from_number(0),
        layout: layout.clone(),
        visible_layout: layout,
        flags: "*".to_string(),
    }
}

fn focus(pane: u32) -> ControlModeEvent {
    ControlModeEvent::WindowPaneChanged {
        window_id: WindowId::from_number(0),
        pane_id: crate::PaneId::from_number(pane),
    }
}

#[test]
fn a_focused_pane_is_moved_once_and_the_window_held_until_the_reply() {
    let (mut core, now) = core("app");
    let panes = (1..=3)
        .map(|k| {
            RowBuilder::<PaneColumn>::new()
                .set(PaneColumn::PaneId, format!("%{k}"))
                .set(PaneColumn::PaneIndex, k - 1)
                .set(PaneColumn::Left, 0)
                .set(PaneColumn::Top, 0)
                .set(PaneColumn::Width, 50)
                .set(PaneColumn::Height, 24)
                .set(PaneColumn::Active, u8::from(k == 1))
                .set(PaneColumn::Command, "bash")
                .set(PaneColumn::Mode, 0)
                .set(PaneColumn::WindowId, "@0")
                .build()
        })
        .collect::<Vec<_>>()
        .join("\n");
    let window = RowBuilder::<WindowColumn>::new()
        .set(WindowColumn::WindowId, "@0")
        .set(WindowColumn::Index, 0)
        .set(WindowColumn::Active, 1)
        .set(WindowColumn::WindowType, "tab")
        .set(WindowColumn::LayoutTag, "test.main-column")
        .set(WindowColumn::TabState, " test.on=yes nonsense")
        .set(WindowColumn::Name, "main")
        .build();
    for (list, rows) in [(TmuxList::Panes, panes), (TmuxList::Windows, window)] {
        core.step(marked(&core, LIST_BEGIN_MARKER, list.name()), now);
        core.step(response(&rows), now);
        core.step(marked(&core, LIST_END_MARKER, ""), now);
    }
    let mut layouts = crate::layout::Layouts::default();
    layouts.insert(
        "test.main-column".to_string(),
        std::sync::Arc::new(crate::layout::main_column::MainColumn),
    );
    assert!(core.aggregator.set_layouts(layouts).is_empty());
    core.step(layout(SHAPED), now);
    let told = core.aggregator.to_tmux_state().windows.remove(0);
    assert!(!told.collapsible, "the client is not told of a stack");
    assert_eq!(told.layout_name.as_deref(), Some("test.main-column"));
    assert_eq!(told.tab_state, crate::tab_state::parse("test.on=yes"));

    let moves = |actions: &[Action<&'static str>]| -> Vec<String> {
        sent(actions)
            .into_iter()
            .filter(|l| l.contains("swap-pane") || l.contains("select-layout"))
            .map(str::to_string)
            .collect()
    };
    let lines = moves(&core.step(focus(3), now));
    assert_eq!(lines.len(), 1, "one line: {lines:?}");
    // No `select-pane`: the swap leaves the keyboard on `%3`, and one landing
    // behind a newer focus would take it back.
    assert!(
        lines[0].contains("{ swap-pane -d -s %3 -t %1 ; select-layout -t @0 '"),
        "{lines:?}"
    );
    assert!(
        (1..=3).all(|k| lines[0].contains(&format!("#{{m:*%{k} *,#{{P:#{{pane_id}} }}}}")))
            && lines[0].starts_with("if-shell -F -t @0 '"),
        "only while the window holds its panes: {lines:?}"
    );
    let landed = lines[0].split('\'').nth(3).expect("the layout");

    // The keyboard goes by way of the pane traded with, tmux 3.8 tells of the
    // window halfway, and a layout from before the move is still on its way:
    // none asks for anything.
    let begin = marked(&core, REPLY_BEGIN_MARKER, "1");
    for event in [begin, focus(1), focus(3), layout(HALFWAY), layout(SHAPED)] {
        let lines = moves(&core.step(event, now));
        assert!(lines.is_empty(), "moved again while held: {lines:?}");
    }
    // tmux answers before it reports the layout the move made, so the window
    // is judged by what the reply reads, not by the last layout reported.
    let rows = [(3, 1), (2, 0), (1, 0)]
        .map(|(pane, active)| format!("@0 {active} %{pane} {landed}"))
        .join("\n");
    core.step(response(&rows), now);
    let lines = moves(&core.step(marked(&core, REPLY_END_MARKER, "1"), now));
    assert!(lines.is_empty(), "in shape already: {lines:?}");

    // Let go: the next focus moves panes again.
    assert_eq!(moves(&core.step(focus(2), now)).len(), 1);
}
