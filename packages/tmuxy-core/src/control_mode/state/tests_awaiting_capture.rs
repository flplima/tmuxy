//! A pane whose screen is unknown — moved to another window, or just
//! appeared — holds its `%output` until its capture lands (A9).

use super::tests::*;
use super::tests_capture::captures;
use super::*;
use crate::constants::tmux_formats::{PaneColumn, RowBuilder, StashColumn, TmuxList};
use crate::ids::test_ids::{pid, wid};

/// A pane that moved windows (break-pane) holds its `%output` until the
/// capture of its new place lands. When that capture fails, the hold must
/// be released with it, or the pane goes blind: every line it prints from
/// then on is dropped until some later capture happens to land.
#[test]
fn a_moved_pane_whose_capture_fails_gets_its_output_back() {
    let mut agg = StateAggregator::new();
    seed_pane(&mut agg, "%0", "@0");
    for w in ["@0", "@1"] {
        agg.windows.insert(wid(w), WindowState::new(wid(w), 0));
    }
    let layout = "0000,80x24,0,0,0";
    let moved = agg.process_event(ControlModeEvent::LayoutChange {
        window_id: wid("@1"),
        layout: layout.into(),
        visible_layout: layout.into(),
        flags: String::new(),
    });
    assert_eq!(
        moved.panes_needing_refresh,
        vec![pid("%0")],
        "a move captures the pane"
    );
    agg.queue_captures(&[pid("%0")]);

    let held = agg.process_event(ControlModeEvent::Output {
        pane_id: pid("%0"),
        content: b"STALE\r\n".to_vec(),
    });
    assert!(
        !held.state_changed,
        "output is held while the capture is in flight"
    );

    agg.process_event(response(&marked(&agg, CAPTURE_BEGIN_MARKER, "0"), true));
    agg.process_event(ControlModeEvent::CommandResponse {
        output: "can't find pane: %0\n".to_string(),
        success: false,
    });

    let after = agg.process_event(ControlModeEvent::Output {
        pane_id: pid("%0"),
        content: b"FRESH".to_vec(),
    });
    assert!(
        after.state_changed,
        "output reaches the pane once the capture is over"
    );
    let first_row: String = agg.panes.get_mut("%0").unwrap().get_content()[0]
        .iter()
        .map(|c| c.char.clone())
        .collect();
    assert_eq!(first_row.trim_end(), "FRESH");
}

/// A pane-group member swapped back in from the stash is new to the
/// aggregator, and on tmux 3.2, where no `%layout-change` announces the swap,
/// the keys typed into it arrive before the list-panes row that places it.
/// Its screen comes from the capture alone: a grid built from what it printed
/// since showed the pane with every earlier line gone until the capture
/// landed.
#[test]
fn a_pane_that_appears_shows_no_screen_before_its_capture() {
    let mut agg = StateAggregator::new();
    let screen = |agg: &mut StateAggregator| -> String {
        agg.panes
            .get_mut("%3")
            .unwrap()
            .get_content()
            .iter()
            .map(|row| row.iter().map(|c| c.char.clone()).collect::<String>())
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_string()
    };
    let typed = |agg: &mut StateAggregator, keys: &[u8]| {
        agg.step(ControlModeEvent::Output {
            pane_id: pid("%3"),
            content: keys.to_vec(),
        })
    };

    typed(&mut agg, b"\r$ ALPHA");
    let appeared = listed(&mut agg, TmuxList::Panes, &pane_row("%3", "@0", false));
    assert!(
        appeared.effects.iter().any(|e| captures(e, "%3")),
        "a pane that appears is captured ({:?})",
        appeared.effects
    );
    typed(&mut agg, b"KEY");
    assert_eq!(screen(&mut agg), "", "no fragment before the capture");

    agg.step(response(&marked(&agg, CAPTURE_BEGIN_MARKER, "3"), true));
    agg.step(response(
        "$ echo ALPHA_HOME\nALPHA_HOME\n$ ALPHAKEY\n",
        true,
    ));
    agg.step(response(&marked(&agg, CAPTURE_END_MARKER, ""), true));
    let captured = screen(&mut agg);
    assert!(
        captured.contains("ALPHA_HOME") && captured.contains("$ ALPHAKEY"),
        "the capture is the screen: {captured:?}"
    );

    typed(&mut agg, b"\r\nAFTER");
    assert!(
        screen(&mut agg).contains("AFTER"),
        "output after the capture reaches the pane"
    );
}

/// A pane-group member parked in the stash and swapped back in starts from
/// the screen it left with. Built blank until its capture landed, it drew
/// the group's pane empty for that round trip on every switch.
#[test]
fn a_member_swapped_back_in_shows_its_last_screen_before_its_capture() {
    let mut agg = StateAggregator::new();
    let member = |id: &str| {
        pane_row_builder(id, "@0")
            .set(PaneColumn::GroupId, "g3")
            .build()
    };
    // What the client is sent of %3, in view or parked.
    let shown = |agg: &mut StateAggregator| -> String {
        let pane = agg
            .to_tmux_state()
            .panes
            .into_iter()
            .find(|p| p.tmux_id == "%3");
        pane.expect("sent")
            .content
            .iter()
            .map(|row| row.iter().map(|c| c.char.clone()).collect::<String>())
            .collect::<Vec<_>>()
            .join("\n")
    };
    let capture = |agg: &mut StateAggregator, screen: &str| {
        agg.step(response(&marked(agg, CAPTURE_BEGIN_MARKER, "3"), true));
        agg.step(response(screen, true));
        agg.step(response(&marked(agg, CAPTURE_END_MARKER, ""), true));
    };

    // Not tagged yet when it leaves view: joining a group tags and parks the
    // pane in one command list, before any list-panes reads the tag.
    listed(&mut agg, TmuxList::Panes, &pane_row("%3", "@0", false));
    capture(&mut agg, "$ echo PARKED\nPARKED\n$\n");
    assert!(shown(&mut agg).contains("PARKED"));

    // Switched out: the other member in its slot, it in the stash.
    listed(&mut agg, TmuxList::Panes, &member("%4"));
    listed(
        &mut agg,
        TmuxList::Stash,
        &RowBuilder::<StashColumn>::new()
            .set(StashColumn::PaneId, "%3")
            .set(StashColumn::WindowId, "@9")
            .set(StashColumn::GroupId, "g3")
            .set(StashColumn::Command, "zsh")
            .set(StashColumn::Title, "")
            .build(),
    );
    assert!(!agg.panes.contains_key("%3"), "parked, out of the session");
    // Its stub carries that screen: a tab click draws the member in the slot
    // before tmux answers (the client's prediction).
    assert!(
        shown(&mut agg).contains("PARKED"),
        "the parked member's stub carries the screen it left with"
    );

    // Switched back in: its last screen at once, still captured.
    let back = listed(&mut agg, TmuxList::Panes, &member("%3"));
    assert!(
        back.effects.iter().any(|e| captures(e, "%3")),
        "a member swapped in is captured ({:?})",
        back.effects
    );
    assert!(
        shown(&mut agg).contains("PARKED"),
        "the member shows the screen it left with before its capture lands"
    );
    let held = agg.process_event(ControlModeEvent::Output {
        pane_id: pid("%3"),
        content: b"FRAGMENT".to_vec(),
    });
    assert!(!held.state_changed, "output waits for the capture");
    capture(&mut agg, "$ echo PARKED\nPARKED\n$ echo SINCE\nSINCE\n");
    assert!(shown(&mut agg).contains("SINCE"), "the capture replaces it");

    // A member that is gone from the stash too (killed) is not kept.
    listed(&mut agg, TmuxList::Panes, &member("%4"));
    listed(&mut agg, TmuxList::Stash, "");
    assert!(
        agg.parked_panes.is_empty(),
        "nothing kept for a pane that is gone"
    );
}

/// The stash list is as old as its last reply. A member that left its group
/// since has a pane of its own here and is still on that list: sent as both,
/// the client drew the pane twice, one copy on top of the other.
#[test]
fn a_member_back_from_the_stash_is_in_the_state_once() {
    let mut agg = StateAggregator::new();
    let grouped = |pane: &str| {
        pane_row_builder(pane, "@0")
            .set(PaneColumn::GroupId, "g5")
            .build()
    };
    let parked = RowBuilder::<StashColumn>::new()
        .set(StashColumn::PaneId, "%2")
        .set(StashColumn::WindowId, "@9")
        .set(StashColumn::GroupId, "g5")
        .build();
    let windows_of = |agg: &mut StateAggregator, id: &str| -> Vec<String> {
        let panes = agg.to_tmux_state().panes;
        let of_pane = panes.iter().filter(|p| p.tmux_id == pid(id));
        of_pane.map(|p| p.window_id.to_string()).collect()
    };

    agg.active_window_id = Some(wid("@0"));
    listed(&mut agg, TmuxList::Panes, &grouped("%1"));
    listed(&mut agg, TmuxList::Stash, &parked);
    assert_eq!(windows_of(&mut agg, "%2"), ["@9"], "parked, it is a stub");

    let both = format!("{}\n{}", grouped("%1"), pane_row("%2", "@0", false));
    listed(&mut agg, TmuxList::Panes, &both);
    assert_eq!(windows_of(&mut agg, "%2"), ["@0"], "back, it is itself");
}

/// tmux drops what a paused pane printed while this client was behind, and
/// a resume restarts the stream from the pane's output at that moment: the
/// resume reads the pane again in the same list, so tmux reads no output
/// between the two. A capture already on its way ran before the resume and
/// does not stand in for it.
#[test]
fn a_paused_pane_is_resumed_and_captured_in_one_list() {
    let mut agg = StateAggregator::new();
    seed_pane(&mut agg, "%0", "@0");
    mark_initial_sync_done(&mut agg);
    agg.queue_captures(&[pid("%0")]);

    let paused = agg.step(ControlModeEvent::Pause { pane_id: pid("%0") });
    let sent: Vec<(Batch, &String)> = paused
        .effects
        .iter()
        .filter_map(|effect| match effect {
            SideEffect::Send { batch, commands } => Some(commands.iter().map(|c| (*batch, c))),
            _ => None,
        })
        .flatten()
        .collect();
    let [(Batch::Resume, line)] = sent.as_slice() else {
        panic!("the pause is answered by one resume line: {sent:?}");
    };
    let (resume, capture) = line.split_once(" ; ").expect("a list");
    assert_eq!(resume, "refresh-client -A '%0:continue'");
    assert!(capture.contains("capture-pane -t %0 "), "{line}");
}
