use super::tests::*;
use super::*;
use crate::constants::tmux_formats::{PaneColumn, TmuxList, WindowColumn};
use crate::ids::test_ids::{pid, wid};
use crate::WindowType;

/// A list-panes row for `%3` in `window_id` with the given title and
/// border title (see `pane_row_builder`); the builder escapes the commas in
/// the two titles the way the format has tmux send them.
pub(super) fn list_panes_line(title: &str, window_id: &str, border_title: &str) -> String {
    pane_row_builder("%3", window_id)
        .set(PaneColumn::Title, title)
        .set(PaneColumn::BorderTitle, border_title)
        .build()
}

/// The cursor shape is whatever the program last asked for with DECSCUSR,
/// read off the terminal parser; a request outside 0–6 is not one, and a
/// resize does not forget the last one.
#[test]
fn the_cursor_shape_is_the_last_decscusr_the_output_asked_for() {
    let mut pane = PaneState::new(pid("%1"), 80, 24);
    pane.process_output(b"hello \x1b[5 q world");
    assert_eq!(pane.cursor_shape, 5);
    pane.process_output(b"\x1b[9 q");
    assert_eq!(pane.cursor_shape, 5, "9 is not a cursor style");
    pane.resize(100, 30);
    pane.process_output(b"more");
    assert_eq!(pane.cursor_shape, 5, "a resize keeps the shape");
    pane.process_output(b"\x1b[0 q");
    assert_eq!(pane.cursor_shape, 0);
}

#[test]
fn a_row_with_the_wrong_number_of_fields_is_dropped() {
    // The format escapes every free-text column and every `@tmuxy-*` option,
    // so a row has exactly one field per column; anything else is not a pane
    // row and must not become a pane with its fields shifted.
    let mut agg = StateAggregator::new();
    assert_eq!(
        agg.parse_list_panes_line(
            "%3,0,0,0,80,24,0,0,1,zsh,a, b,0,0,0,0,@4,,0,0,0,0,0,0,100,,,,,,,,,,"
        ),
        None,
        "an unescaped comma makes one field too many"
    );
    assert_eq!(
        agg.parse_list_panes_line("%3,0,0,0,80,24,0,0,1,zsh,,0,0,0,0,@4,,0,0,0,0,0,0,100,,"),
        None,
        "a short row"
    );
    assert!(agg.panes.is_empty());
}

#[test]
fn list_panes_plain_title_parses_window_id() {
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line("nvim", "@4", ""));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.window_id, Some(wid("@4")));
    assert_eq!(pane.title, "nvim");
    assert_eq!(pane.history_size, 100);
}

#[test]
fn a_kitty_graphics_query_is_not_a_pane_title() {
    // What a pane running agy is called while it probes for graphics
    // support: tmux takes the unwrapped APC string for a title. The pane
    // keeps the process name instead of being named after a protocol.
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line(
        "Ga=q,f=32,s=1,v=1,i=31;AAAAAA==",
        "@4",
        "",
    ));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.title, "");

    // A query with no payload is the same thing.
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line("Ga=q,i=31", "@4", ""));
    assert_eq!(agg.panes.get("%3").expect("pane parsed").title, "");
}

#[test]
fn a_real_title_that_starts_with_g_is_kept() {
    // The guard above must not eat an application's own title, however it
    // starts — only the shape of a Kitty escape counts.
    for title in [
        "Go build ./...",
        "G",
        "Gemini",
        "Ga=q, and then some prose",
        "Gruvbox: colors=8",
    ] {
        let mut agg = StateAggregator::new();
        agg.parse_list_panes_line(&list_panes_line(title, "@4", ""));
        let pane = agg.panes.get("%3").expect("pane parsed");
        assert_eq!(
            pane.title, title,
            "{title} is a title, not a graphics payload"
        );
    }
}

#[test]
fn list_panes_parses_rows_captured_from_a_real_tmux() {
    // `TmuxList::Panes` output as a real tmux (3.7c) sends
    // it: one pane whose app set no title (empty title field) and one that
    // set a comma-laden one over OSC 2, its commas escaped by the format.
    // Unlike `list_panes_line`, this carries tmux's real habit of leaving the
    // copy-mode/selection numerics EMPTY rather than zero.
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line("%0,0,0,0,80,12,0,0,1,sleep,,0,,,,@0, ,0,0,0,,,,0,,,,,,,,,,");
    agg.parse_list_panes_line(
        "%1,1,0,13,80,11,0,0,0,sleep,✳ Add tests%2C docs%2C and CI,0,,,,@0, ,0,0,0,,,,0,,,,,,,,,,",
    );

    let untitled = agg.panes.get("%0").expect("untitled pane parsed");
    assert_eq!(untitled.title, "", "no app title means an empty field");
    assert_eq!(untitled.window_id, Some(wid("@0")));
    assert_eq!(untitled.command, "sleep");

    let titled = agg.panes.get("%1").expect("titled pane parsed");
    assert_eq!(titled.title, "✳ Add tests, docs, and CI");
    assert_eq!(titled.window_id, Some(wid("@0")));
}

#[test]
fn list_panes_empty_title_keeps_fields_aligned() {
    // The pane format asks tmux for the APP-SET title only, so a pane whose
    // app never set one arrives with an EMPTY title field, which is a field
    // like any other.
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line("", "@4", ""));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.window_id, Some(wid("@4")));
    assert_eq!(pane.title, "");
    assert_eq!(pane.command, "zsh");
    assert_eq!(pane.history_size, 100);
}

#[test]
fn list_panes_reads_the_pane_state_tail() {
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(
        "%3,0,0,0,80,24,0,0,1,claude,,0,0,0,0,@4, ,0,0,0,0,0,0,100,,,needs-input,,,,,,,",
    );
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.pane_state.as_deref(), Some("needs-input"));
    // The fields before it still land where they did.
    assert_eq!(pane.window_id, Some(wid("@4")));
    assert_eq!(pane.command, "claude");
    assert_eq!(pane.history_size, 100);
}

#[test]
fn list_panes_leaves_an_undeclared_pane_stateless() {
    // The common case: nothing set `@tmuxy-pane-state`, so the field
    // arrives empty. Empty must stay None rather than becoming an
    // empty-string state the client would have to special-case.
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line("nvim", "@4", ""));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.pane_state, None);
}

#[test]
fn list_panes_reads_the_ask_tail() {
    // `tmuxy pane send -t` writes base64, so the payload is inert to the
    // comma-split even when the question itself is full of commas.
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(
        "%3,0,0,0,80,24,0,0,1,zsh,,0,0,0,0,@4, ,0,0,0,0,0,0,100,,,,eyJ0b2tlbiI6ImExIn0=,,,,,,",
    );
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.pane_ask.as_deref(), Some("eyJ0b2tlbiI6ImExIn0="));
    // The tail field before it is still read as its own.
    assert_eq!(pane.pane_state, None);
    assert_eq!(pane.history_size, 100);
}

#[test]
fn list_panes_leaves_an_unasked_pane_without_a_question() {
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line("nvim", "@4", ""));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.pane_ask, None);
}

#[test]
fn pane_delta_carries_a_changed_ask() {
    // The question appearing and being answered both have to reach the
    // client through the delta pass — the overlay is drawn from it.
    let prev = tmux_pane("%3");
    let mut asking = prev.clone();
    asking.pane_ask = Some("eyJ0b2tlbiI6ImExIn0=".to_string());

    assert_eq!(
        super::delta_emit::pane_delta(&prev, &asking).pane_ask,
        Some(Some("eyJ0b2tlbiI6ImExIn0=".to_string()))
    );
    // Answering unsets the option, which must clear it on the client.
    assert_eq!(
        super::delta_emit::pane_delta(&asking, &prev).pane_ask,
        Some(None),
        "an answered question has to clear, not linger"
    );
    assert_eq!(
        super::delta_emit::pane_delta(&asking, &asking).pane_ask,
        None
    );
}

#[test]
fn pane_delta_carries_a_changed_pane_state() {
    // An agent moving from working to needs-input has to reach the client
    // through the delta pass, not just the initial snapshot.
    let mut prev = tmux_pane("%3");
    prev.pane_state = Some("working".to_string());
    let mut curr = prev.clone();
    curr.pane_state = Some("needs-input".to_string());

    let delta = super::delta_emit::pane_delta(&prev, &curr);
    assert_eq!(delta.pane_state, Some(Some("needs-input".to_string())));

    // An agent clearing the option on exit clears it on the client too.
    let mut cleared = curr.clone();
    cleared.pane_state = None;
    let clearing = super::delta_emit::pane_delta(&curr, &cleared);
    assert_eq!(clearing.pane_state, Some(None));

    // ...and an unchanged pane puts nothing on the wire.
    assert_eq!(super::delta_emit::pane_delta(&curr, &curr).pane_state, None);
}

#[test]
fn pane_delta_carries_a_changed_title() {
    // A pane header shows the app's own title, so a title change has to
    // survive the delta pass — it used to be dropped, leaving the client
    // stuck on whatever title the initial snapshot carried.
    let mut prev = tmux_pane("%3");
    prev.title = "old".to_string();
    let mut curr = prev.clone();
    curr.title = "✳ new title".to_string();

    let delta = super::delta_emit::pane_delta(&prev, &curr);
    assert_eq!(delta.title.as_deref(), Some("✳ new title"));

    let unchanged = super::delta_emit::pane_delta(&curr, &curr);
    assert_eq!(
        unchanged.title, None,
        "an unchanged title stays off the wire"
    );
}

#[test]
fn list_panes_title_with_commas_keeps_window_id() {
    // Regression: a pane title containing commas used to shift the
    // comma-split fields, parsing window_id as "" and blanking the tab. The
    // format now escapes them, and the parser puts them back.
    let title = "✳ Add Storybook, tests, PWA support and deploy Backstage";
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line(title, "@4", ""));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(
        pane.window_id,
        Some(wid("@4")),
        "window_id must survive a comma title"
    );
    assert_eq!(pane.title, title);
    assert_eq!(pane.scroll_position, 0);
    assert_eq!(pane.history_size, 100);
}

#[test]
fn list_panes_commas_in_both_title_and_border_title() {
    let title = "feat: a, b, c";
    let border = "x, y, z";
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&list_panes_line(title, "@9", border));
    let pane = agg.panes.get("%3").expect("pane parsed");
    assert_eq!(pane.window_id, Some(wid("@9")));
    assert_eq!(pane.title, title);
    assert_eq!(pane.border_title, border);
    assert_eq!(pane.history_size, 100);
}

#[test]
fn list_windows_name_with_commas_keeps_fields_aligned() {
    // Regression: window_name is free text; the format comma-escapes it, so
    // a name like "build, test" stays one field and can't shift
    // window_active/@tmuxy-window-type/floats.
    let name = "build, test";
    let line = format!(
        "@7,3,1,tab,,,,,,,,,,,,0,,,,{}",
        name.replace(',', crate::constants::tmux_formats::COMMA_ESCAPE)
    );
    let mut agg = StateAggregator::new();
    agg.parse_list_windows_line(&line);
    let w = agg.windows.get("@7").expect("window parsed");
    assert_eq!(w.index, 3, "index must not be shifted by the comma name");
    assert_eq!(w.name, name);
    assert!(w.active);
    assert_eq!(w.window_type, Some(WindowType::Tab));
    assert!(!w.zoomed);
    assert_eq!(agg.active_window_id, Some(wid("@7")));
}

/// Zoom has to come from `list-windows`, not only from `%layout-change`
/// flags: window state is rebuilt from list-windows on every fresh client
/// connect, which is exactly when a client attaching to an already-zoomed
/// window would otherwise render it un-zoomed.
#[test]
fn list_windows_carries_the_zoom_flag() {
    let mut agg = StateAggregator::new();
    agg.parse_list_windows_line(
        &window_row("@9", 2, true, "editor")
            .set(WindowColumn::WindowType, "tab")
            .set(WindowColumn::Zoomed, 1)
            .build(),
    );
    assert!(agg.windows.get("@9").expect("window parsed").zoomed);

    // ...and clears it again when the window is no longer zoomed.
    agg.parse_list_windows_line(
        &window_row("@9", 2, true, "editor")
            .set(WindowColumn::WindowType, "tab")
            .build(),
    );
    assert!(!agg.windows.get("@9").expect("window parsed").zoomed);
}

/// A closed sidebar column keeps its window (the dock's shell survives a
/// close), so "hidden" has to travel as its own flag — read from the same
/// poll as the width, and cleared when the option is unset.
#[test]
fn a_collapsible_window_keeps_only_the_active_row_expanded() {
    let mut agg = StateAggregator::new();
    agg.parse_list_windows_line(
        &window_row("@1", 0, true, "shell")
            .set(WindowColumn::WindowType, "tab")
            .set(WindowColumn::Collapsible, "1")
            .build(),
    );
    // Three stacked rows, the middle one active.
    let layout = "0000,80x32,0,0[80x10,0,0,1,80x10,0,11,2,80x10,0,22,3]";
    let r = agg.process_event(ControlModeEvent::LayoutChange {
        window_id: wid("@1"),
        layout: layout.into(),
        visible_layout: layout.into(),
        flags: String::new(),
    });
    assert!(
        r.commands.is_empty(),
        "no active pane known yet: nothing to reshape"
    );

    let r = agg.process_event(ControlModeEvent::WindowPaneChanged {
        window_id: wid("@1"),
        pane_id: pid("%2"),
    });
    assert_eq!(r.commands.len(), 1);
    assert!(r.commands[0].starts_with("select-layout -t @1 '"));
    let sent = r.commands[0]
        .trim_start_matches("select-layout -t @1 '")
        .trim_end_matches('\'');
    // The top row asks for two: one of them is the status line tmux draws
    // on a pane's top border, which for that row comes out of the pane.
    assert_eq!(
        crate::layout::first_level_heights(sent),
        Some(vec![2, 27, 1])
    );

    // tmux applies it and reports the new layout: already in shape, no echo.
    let r = agg.process_event(ControlModeEvent::LayoutChange {
        window_id: wid("@1"),
        layout: sent.to_string(),
        visible_layout: sent.to_string(),
        flags: String::new(),
    });
    assert!(r.commands.is_empty());

    // The flag drops: the rows are evened back out on the next poll.
    agg.parse_list_windows_line(
        &window_row("@1", 0, true, "shell")
            .set(WindowColumn::WindowType, "tab")
            .build(),
    );
    let cmds = agg.collapsible_layout_commands(None);
    assert_eq!(cmds.len(), 1);
    let sent = cmds[0]
        .trim_start_matches("select-layout -t @1 '")
        .trim_end_matches('\'');
    assert_eq!(
        crate::layout::first_level_heights(sent),
        Some(vec![10, 10, 10])
    );
}

/// A zoomed window's `%layout-change` carries the full layout (every pane at
/// its split size) and the visible one (the zoomed pane at the window's size).
/// The pane was resized to the first and then to the second: every zoom
/// reflowed its emulator twice, and a layout that changed nothing still
/// queued a capture, sized for the split.
#[test]
fn a_zoomed_pane_is_sized_once_to_what_is_drawn() {
    let mut agg = StateAggregator::new();
    agg.parse_list_windows_line(
        &window_row("@1", 0, true, "shell")
            .set(WindowColumn::WindowType, "tab")
            .build(),
    );
    let full = "0000,80x24,0,0{40x24,0,0,1,39x24,41,0,2}";
    let visible = "0000,80x24,0,0,1";
    let zoom = || ControlModeEvent::LayoutChange {
        window_id: wid("@1"),
        layout: full.into(),
        visible_layout: visible.into(),
        flags: "*Z".into(),
    };
    agg.process_event(zoom());
    let pane = agg.panes.get(&pid("%1")).expect("pane placed");
    assert_eq!((pane.width, pane.height), (80, 24));
    let hidden = agg.panes.get(&pid("%2")).expect("pane placed");
    assert_eq!((hidden.width, hidden.x), (39, 41));

    let again = agg.process_event(zoom());
    assert!(
        again.panes_needing_refresh.is_empty(),
        "nothing changed size: {:?}",
        again.panes_needing_refresh
    );
}

/// A tmuxy command typed at a prompt runs as tmuxy's own binary: while it
/// runs, the pane is named by the shell it was typed into, as a send's
/// question names its caller, and by its program again once another runs.
#[test]
fn a_pane_running_tmuxy_itself_keeps_its_shells_name() {
    let own = &crate::program::own_names()[0];
    let row = |command: &str| {
        pane_row_builder("%3", "@4")
            .set(PaneColumn::Command, command)
            .build()
    };
    let mut agg = StateAggregator::new();
    agg.parse_list_panes_line(&row("bash"));
    agg.parse_list_panes_line(&row(own));
    assert_eq!(agg.panes.get("%3").expect("pane parsed").command, "bash");
    agg.parse_list_panes_line(&row("vim"));
    assert_eq!(agg.panes.get("%3").expect("pane parsed").command, "vim");
}

/// A pane-group switch swaps the clicked member in from the stash, and tmux
/// 3.2 announces that swap only by naming it the window's active pane: no
/// `%layout-change`. The list still had the member swapped out in the
/// window, so the state named no active pane and drew the old member, until
/// some unrelated re-list (seconds; the 15s heartbeat at worst). The
/// notification is the news that the list is stale, and it re-lists.
#[test]
fn an_active_pane_the_window_does_not_list_relists_the_panes() {
    let mut agg = StateAggregator::new();
    seed_active_pane(&mut agg, "%1", "@0");
    mark_initial_sync_done(&mut agg);
    let relists = |result: &StepResult| {
        result.effects.iter().any(|e| {
            matches!(e, SideEffect::Send { batch: Batch::PaneRefresh, commands }
                if commands.iter().any(|c| c.contains("list-panes")))
        })
    };

    let swapped_in = agg.step(ControlModeEvent::WindowPaneChanged {
        window_id: wid("@0"),
        pane_id: pid("%2"),
    });
    assert_eq!(
        agg.to_tmux_state().active_pane_id,
        None,
        "until the list answers, the window's active pane is none it holds"
    );
    assert!(
        relists(&swapped_in),
        "the panes are listed again ({:?})",
        swapped_in.effects
    );

    listed(&mut agg, TmuxList::Panes, &pane_row("%2", "@0", false));
    let state = agg.to_tmux_state();
    assert_eq!(state.active_pane_id, Some(pid("%2")));
    assert!(
        !state.panes.iter().any(|p| p.tmux_id == pid("%1")),
        "the member swapped out is gone from the window"
    );

    // Focus moving between panes the list holds costs no list.
    let reselected = agg.step(ControlModeEvent::WindowPaneChanged {
        window_id: wid("@0"),
        pane_id: pid("%2"),
    });
    assert!(!relists(&reselected), "{:?}", reselected.effects);
}
