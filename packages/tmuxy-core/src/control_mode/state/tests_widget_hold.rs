//! A widget's marker lines never reach a client as terminal text
//! (`widget_hold.rs`): `tmuxy-widget` tags the pane, then prints the marker,
//! and the tag reaches the aggregator only with a later `list-panes`.

use super::tests::*;
use super::*;
use crate::constants::tmux_formats::{PaneColumn, TmuxList};
use crate::ids::test_ids::pid;

/// What `tmuxy open site.html` prints, as the pane's own output: the title,
/// the marker, then the preview's own marker lines.
const PREVIEW: &[u8] =
    b"\x1b]2;site.html\x07__TMUXY_WIDGET__:preview\r\n__FILE__:/tmp/site.html\r\n__REV__:1\r\n";
const PROMPT: &[u8] = b"$ tmuxy open site.html\r\n";

/// The rows of `pane` an update hands a client: a full state's, a new pane's,
/// or the rows a delta changed.
fn rows_sent(update: &crate::StateUpdate, pane: &str) -> Vec<String> {
    let text =
        |line: &crate::TerminalLine| line.iter().map(|c| c.char.as_str()).collect::<String>();
    let whole = |panes: &[crate::TmuxPane]| -> Vec<String> {
        panes
            .iter()
            .filter(|p| p.tmux_id == pid(pane))
            .flat_map(|p| p.content.iter().map(text).collect::<Vec<_>>())
            .collect()
    };
    match update {
        crate::StateUpdate::Full { state } => whole(&state.panes),
        crate::StateUpdate::Delta { delta } => {
            let mut rows = delta.new_panes.as_deref().map(whole).unwrap_or_default();
            if let Some(Some(changed)) = delta.panes.as_ref().and_then(|p| p.get(pane)) {
                if let Some(content) = &changed.content {
                    rows.extend(content.values().map(text));
                }
            }
            rows
        }
    }
}

/// A shell pane `%0`, its prompt already sent to the client.
fn shell() -> StateAggregator {
    let mut agg = StateAggregator::new();
    seed_active_pane(&mut agg, "%0", "@0");
    mark_initial_sync_done(&mut agg);
    output(&mut agg, PROMPT);
    agg.to_state_update().expect("the first state");
    agg
}

fn output(agg: &mut StateAggregator, bytes: &[u8]) -> StepResult {
    agg.step(ControlModeEvent::Output {
        pane_id: pid("%0"),
        content: bytes.to_vec(),
    })
}

/// Whether `step` asked tmux for the panes again.
fn relists(step: &StepResult) -> bool {
    step.effects.iter().any(|effect| {
        matches!(effect, SideEffect::Send { batch: Batch::PaneRefresh, commands }
            if commands.iter().any(|c| c.contains("list-panes")))
    })
}

/// Everything a client is handed now: the next update, and the state a
/// client joining now is given. Fails on any part of a marker.
fn assert_no_marker_sent(agg: &mut StateAggregator, when: &str) {
    let mut rows = agg
        .to_state_update()
        .map(|update| rows_sent(&update, "%0"))
        .unwrap_or_default();
    rows.extend(rows_sent(
        &crate::StateUpdate::Full {
            state: agg.to_client_state(),
        },
        "%0",
    ));
    for row in rows {
        assert!(!row.contains('_'), "{when}: a client was sent {row:?}");
    }
}

/// The pane as tmux lists it, tagged with `widget` (empty: untagged).
fn list_panes(agg: &mut StateAggregator, widget: &str) {
    listed(
        agg,
        TmuxList::Panes,
        &pane_row_builder("%0", "@0")
            .set(PaneColumn::Widget, widget)
            .build(),
    );
}

/// The marker cut at every byte, the two halves in two `%output`s: no
/// update carries any of it until the `list-panes` the first half asked for
/// lands, and that one carries the tag and the marker together.
#[test]
fn a_widget_marker_cut_anywhere_reaches_no_client_before_its_tag() {
    for cut in 1..PREVIEW.len() {
        let mut agg = shell();
        let (head, tail) = PREVIEW.split_at(cut);
        let mut asked = relists(&output(&mut agg, head));
        assert_no_marker_sent(&mut agg, &format!("cut at {cut}, first half"));
        asked |= relists(&output(&mut agg, tail));
        assert_no_marker_sent(&mut agg, &format!("cut at {cut}, second half"));
        assert!(asked, "cut at {cut}: the marker asks for the panes again");

        list_panes(&mut agg, "preview");
        let state = agg.to_client_state();
        let pane = &state.panes[0];
        assert_eq!(pane.pane_widget.as_deref(), Some("preview"));
        let update = agg
            .to_state_update()
            .expect("the tag and the marker go out");
        assert!(
            rows_sent(&update, "%0")
                .iter()
                .any(|row| row.trim_end() == "__TMUXY_WIDGET__:preview"),
            "cut at {cut}: the marker goes out with its tag"
        );
    }
}

/// tmux may answer the `list-panes` between the two halves of a cut marker:
/// the tag is known, the marker is not whole yet, and what there is of it is
/// still not drawn.
#[test]
fn a_tag_that_lands_between_the_halves_of_a_marker_shows_no_half() {
    let marker_at = b"\x1b]2;site.html\x07".len();
    for cut in marker_at + 1..marker_at + "__TMUXY_WIDGET__:preview".len() {
        let mut agg = shell();
        let (head, tail) = PREVIEW.split_at(cut);
        output(&mut agg, head);
        list_panes(&mut agg, "preview");
        assert_no_marker_sent(&mut agg, &format!("cut at {cut}, tag in between"));
        output(&mut agg, tail);
        let rows = agg
            .to_state_update()
            .map(|update| rows_sent(&update, "%0"))
            .unwrap_or_default();
        assert!(
            rows.iter()
                .any(|row| row.trim_end() == "__TMUXY_WIDGET__:preview"),
            "cut at {cut}: the whole marker goes out"
        );
    }
}

/// A new pane is captured once tmux lists it, and the widget may have printed
/// its marker by then while the list that placed the pane predates its tag.
#[test]
fn a_capture_holding_a_marker_is_held_for_its_tag() {
    let mut agg = shell();
    agg.step(response(&marked(&agg, CAPTURE_BEGIN_MARKER, "0"), true));
    let step = agg.step(response(
        "__TMUXY_WIDGET__:preview\n__FILE__:/tmp/site.html\n",
        true,
    ));
    agg.step(response(&marked(&agg, CAPTURE_END_MARKER, ""), true));
    assert!(relists(&step), "the capture asks for the panes again");
    assert_no_marker_sent(&mut agg, "captured");
    list_panes(&mut agg, "preview");
    assert_eq!(
        agg.to_client_state().panes[0].pane_widget.as_deref(),
        Some("preview")
    );
}

/// A marker the pane printed with no tag behind it (a `cat` of a crafted
/// file) is terminal text: held one round trip, then drawn as it is.
#[test]
fn a_marker_with_no_tag_behind_it_is_drawn_once_tmux_answers() {
    let mut agg = shell();
    output(&mut agg, PREVIEW);
    assert_no_marker_sent(&mut agg, "before the answer");
    list_panes(&mut agg, "");
    let rows = rows_sent(&agg.to_state_update().expect("released"), "%0");
    assert!(
        rows.iter()
            .any(|row| row.contains("__TMUXY_WIDGET__:preview")),
        "the pane's own text is shown: {rows:?}"
    );
    // Printed again while still on screen, it is not held again.
    assert!(!relists(&output(&mut agg, b"more\r\n")));
}
