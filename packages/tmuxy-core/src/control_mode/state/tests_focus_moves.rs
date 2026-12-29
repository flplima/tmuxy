//! The count of focus moves a client reads its own pins against (P16).

use super::tests::*;
use super::*;
use crate::constants::tmux_formats::{PaneColumn, TmuxList};

/// Two tabs: `@0` with `%0` and `%1`, on screen, and `@1` with `%2`.
fn two_tabs() -> StateAggregator {
    let mut agg = StateAggregator::new();
    listed(&mut agg, TmuxList::Panes, &rows("%0"));
    let windows = [
        window_row("@0", 0, true, "one").build(),
        window_row("@1", 1, false, "two").build(),
    ];
    listed(&mut agg, TmuxList::Windows, &windows.join("\n"));
    // The captures the new panes asked for land: the first state waits for them.
    for pane in ["0", "1", "2"] {
        for line in [
            marked(&agg, CAPTURE_BEGIN_MARKER, pane),
            "$ ".to_string(),
            marked(&agg, CAPTURE_END_MARKER, ""),
        ] {
            agg.step(response(&line, true));
        }
    }
    agg
}

fn rows(active: &str) -> String {
    let row = |pane: &str, window: &str, is_active: bool| {
        pane_row_builder(pane, window)
            .set(PaneColumn::Active, u8::from(is_active))
            .build()
    };
    [
        row("%0", "@0", active == "%0"),
        row("%1", "@0", active == "%1"),
        row("%2", "@1", true),
    ]
    .join("\n")
}

fn says(agg: &mut StateAggregator, line: &str) {
    let event = crate::control_mode::Parser::new().parse_line(line);
    agg.step(event.expect("a line the parser knows"));
}

/// A move there and back between two states the client is sent leaves the
/// focus where it was: only the count tells it from no move at all.
#[test]
fn every_focus_move_is_counted_and_sent_even_one_back_to_where_it_was() {
    let mut agg = two_tabs();
    assert!(matches!(
        agg.to_state_update(),
        Some(crate::StateUpdate::Full { .. })
    ));
    let before = agg.to_tmux_state().focus_rev;

    says(&mut agg, "%window-pane-changed @0 %1");
    says(&mut agg, "%window-pane-changed @0 %0");
    match agg.to_state_update() {
        Some(crate::StateUpdate::Delta { delta }) => {
            assert_eq!(delta.focus_rev, Some(before + 2));
            assert_eq!(delta.active_pane_id, None);
        }
        other => panic!("expected a delta, got {other:?}"),
    }

    says(&mut agg, "%window-pane-changed @0 %0");
    listed(&mut agg, TmuxList::Panes, &rows("%0"));
    assert_eq!(agg.to_tmux_state().focus_rev, before + 2, "nothing moved");

    says(&mut agg, "%window-pane-changed @1 %2");
    assert_eq!(
        agg.to_tmux_state().focus_rev,
        before + 2,
        "a tab in the background is not where the keys go"
    );

    listed(&mut agg, TmuxList::Panes, &rows("%1"));
    assert_eq!(
        agg.to_tmux_state().focus_rev,
        before + 3,
        "a move only the list told"
    );
    says(&mut agg, "%session-window-changed $0 @1");
    assert_eq!(agg.to_tmux_state().focus_rev, before + 4, "a tab switch");
}
