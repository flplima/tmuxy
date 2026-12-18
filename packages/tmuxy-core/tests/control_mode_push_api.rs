//! Fixture-based end-to-end test of the sans-IO push API that the wasm/v86 path
//! drives: raw `tmux -CC` control-mode text → `Parser::parse_line` →
//! `StateAggregator::step` → `TmuxState`. Runs in native CI (no browser, no
//! tokio) and exercises the same code the WASM binding reuses verbatim.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use tmuxy_core::constants::tmux_formats::{RowBuilder, TmuxList, WindowColumn};
use tmuxy_core::control_mode::{
    Parser, StateAggregator, BUFFER_BEGIN_MARKER, BUFFER_END_MARKER, CAPTURE_BEGIN_MARKER,
    CAPTURE_END_MARKER, LIST_BEGIN_MARKER, LIST_END_MARKER,
};
use tmuxy_core::TmuxState;

fn feed(parser: &mut Parser, agg: &mut StateAggregator, stream: &str) {
    for line in stream.split('\n') {
        if let Some(event) = parser.parse_line(line) {
            agg.step(event);
        }
    }
}

/// The aggregator's own marked `list`, as tmux answers it: three blocks, the
/// rows (fields in the list's column order) in the middle one.
fn marked_list(agg: &StateAggregator, list: TmuxList, number: u32, rows: &str) -> String {
    let begin = agg.markers().tag(LIST_BEGIN_MARKER);
    let end = agg.markers().tag(LIST_END_MARKER);
    let name = list.name();
    let (a, b, c) = (number, number + 1, number + 2);
    format!(
        "%begin {a} {a} 1\n{begin} {name}\n%end {a} {a} 1\n\
         %begin {b} {b} 1\n{rows}%end {b} {b} 1\n\
         %begin {c} {c} 1\n{end}\n%end {c} {c} 1\n"
    )
}

fn pane_list(agg: &StateAggregator, number: u32, rows: &str) -> String {
    marked_list(agg, TmuxList::Panes, number, rows)
}

/// The aggregator's marked capture of pane `%<pane>`, as tmux answers it: a
/// pane that appears shows nothing, and drops its output, until this lands (A9).
fn pane_capture(agg: &StateAggregator, number: u32, pane: u32, screen: &str) -> String {
    let begin = agg.markers().tag(CAPTURE_BEGIN_MARKER);
    let end = agg.markers().tag(CAPTURE_END_MARKER);
    let (a, b, c) = (number, number + 1, number + 2);
    format!(
        "%begin {a} {a} 1\n{begin} {pane}\n%end {a} {a} 1\n\
         %begin {b} {b} 1\n{screen}%end {b} {b} 1\n\
         %begin {c} {c} 1\n{end}\n%end {c} {c} 1\n"
    )
}

/// A real `tmux -CC` slice: session/window handshake, the list-panes and
/// list-windows answers, and the window layout — what the browser feeds the
/// parser after `attach` + `refresh-client -C`.
fn attach(parser: &mut Parser, agg: &mut StateAggregator) {
    let window = RowBuilder::<WindowColumn>::new()
        .set(WindowColumn::WindowId, "@0")
        .set(WindowColumn::Index, 0)
        .set(WindowColumn::Active, 1)
        .set(WindowColumn::Zoomed, 0)
        .set(WindowColumn::Name, "zsh")
        .build();
    let stream = format!(
        "%begin 1 1 0\n%end 1 1 0\n%session-changed $0 m\n%window-add @0\n{}{}{}",
        pane_list(
            agg,
            2,
            "%0,0,0,0,40,24,0,0,1,zsh,,0,0,0,0,@0,,0,0,0,0,0,0,100,,,,,,,,,,\n\
             %1,1,41,0,39,24,0,0,0,zsh,,0,0,0,0,@0,,0,0,0,0,0,0,100,,,,,,,,,,\n",
        ),
        marked_list(agg, TmuxList::Windows, 5, &format!("{window}\n")),
        "%window-pane-changed @0 %0\n\
         %layout-change @0 8205,80x24,0,0{40x24,0,0,0,39x24,41,0,1} \
         8205,80x24,0,0{40x24,0,0,0,39x24,41,0,1} *\n",
    );
    feed(parser, agg, &stream);
}

fn drive() -> TmuxState {
    let mut parser = Parser::new();
    let mut agg = StateAggregator::with_session_name("m");
    attach(&mut parser, &mut agg);
    agg.to_tmux_state()
}

#[test]
fn reconstructs_two_pane_state_from_control_mode() {
    let state = drive();
    assert_eq!(
        state.panes.len(),
        2,
        "expected 2 panes reconstructed from the control-mode stream, got {}",
        state.panes.len()
    );

    let mut widths: Vec<u32> = state.panes.iter().map(|p| p.width).collect();
    widths.sort_unstable();
    assert_eq!(widths, vec![39, 40], "pane geometry from the layout string");

    assert!(state.panes.iter().all(|p| p.window_id == "@0"));
    let ids: Vec<&str> = state.panes.iter().map(|p| p.tmux_id.as_str()).collect();
    assert!(ids.contains(&"%0") && ids.contains(&"%1"));
}

#[test]
fn serializes_to_the_frontend_wire_shape() {
    // The wasm binding hands `StateUpdate`/`TmuxState` to JS via serde; make sure
    // the JSON carries the fields the tmuxy UI reads.
    let state = drive();
    let json = serde_json::to_value(&state).expect("serialize TmuxState");
    assert_eq!(json["session_name"], "m");
    assert!(json["panes"].as_array().unwrap().len() == 2);
    assert!(json["panes"][0].get("tmux_id").is_some());
}

/// The clipboard writes a copy-mode yank of `buffer` leads to, through the
/// whole push API: %pane-mode-changed, %paste-buffer-changed, then tmux's
/// answer to the marker-wrapped show-buffer the aggregator asks for.
fn clipboard_writes_of_a_yank(buffer: &str) -> Vec<(Option<tmuxy_core::PaneId>, String)> {
    use tmuxy_core::control_mode::{Batch, Notice, SideEffect};

    let mut parser = Parser::new();
    let mut agg = StateAggregator::with_session_name("m");
    attach(&mut parser, &mut agg);

    // A yank happens in copy mode: %pane-mode-changed has the aggregator
    // re-list the pane, and the row tmux answers with carries the copy-mode
    // column. The yank then fires %paste-buffer-changed, and the aggregator
    // must ask for the buffer over the control channel, wrapped in sentinel
    // lines.
    let event = parser.parse_line("%pane-mode-changed %0").unwrap();
    let relist = agg.step(event).effects;
    assert!(
        relist.iter().any(|e| matches!(
            e,
            SideEffect::Send {
                batch: Batch::PaneRefresh,
                ..
            }
        )),
        "a mode change re-lists the pane: {relist:?}"
    );
    let in_copy_mode = pane_list(
        &agg,
        6,
        "%0,0,0,0,40,24,0,0,1,zsh,,1,0,0,0,@0,,0,0,0,0,0,0,100,,,,,,,,,,\n\
         %1,1,41,0,39,24,0,0,0,zsh,,0,0,0,0,@0,,0,0,0,0,0,0,100,,,,,,,,,,\n",
    );
    feed(&mut parser, &mut agg, &in_copy_mode);
    let event = parser.parse_line("%paste-buffer-changed buffer0").unwrap();
    let effects = agg.step(event).effects;
    let cmd = effects
        .iter()
        .find_map(|e| match e {
            SideEffect::Send {
                batch: Batch::Own,
                commands,
            } => commands.first().cloned(),
            _ => None,
        })
        .expect("show-buffer command emitted");
    let begin = agg.markers().tag(BUFFER_BEGIN_MARKER);
    let end = agg.markers().tag(BUFFER_END_MARKER);
    assert!(cmd.contains(&begin) && cmd.contains("show-buffer -b 'buffer0'"));

    // Each command in the list gets its own %begin/%end block, exactly as
    // tmux 3.7a control mode delivers it.
    let response = format!(
        "%begin 3 3 1\n{begin}\n%end 3 3 1\n\
         %begin 4 4 1\n{buffer}\n%end 4 4 1\n\
         %begin 5 5 1\n{end}\n%end 5 5 1\n",
    );
    let mut clipboard = Vec::new();
    for line in response.split('\n') {
        if let Some(event) = parser.parse_line(line) {
            for effect in agg.step(event).effects {
                if let SideEffect::Notify(Notice::Clipboard { pane_id, text }) = effect {
                    clipboard.push((pane_id, text));
                }
            }
        }
    }
    clipboard
}

#[test]
fn copy_mode_yank_mirrors_paste_buffer_to_clipboard() {
    // The marker-wrapped response resolves to a WriteClipboard effect with the
    // exact buffer text — never misread as capture-pane output.
    let clipboard = clipboard_writes_of_a_yank("yanked line one\nyanked line two");
    assert_eq!(clipboard.len(), 1, "exactly one clipboard write");
    assert_eq!(clipboard[0].1, "yanked line one\nyanked line two");
}

/// A paste buffer holds whatever a pane's program put in it, so its mirror
/// gets the same cap as an OSC 52 write — at the aggregator, where the
/// in-browser engine (which has no emitter of its own to check) sees it too.
#[test]
fn a_paste_buffer_over_the_clipboard_cap_is_not_mirrored() {
    use tmuxy_core::control_mode::MAX_CLIPBOARD_BYTES;

    let at_cap = clipboard_writes_of_a_yank(&"x".repeat(MAX_CLIPBOARD_BYTES));
    assert_eq!(at_cap.len(), 1, "a buffer at the cap is mirrored");
    assert_eq!(at_cap[0].1.len(), MAX_CLIPBOARD_BYTES);

    assert!(
        clipboard_writes_of_a_yank(&"x".repeat(MAX_CLIPBOARD_BYTES + 1)).is_empty(),
        "a buffer over the cap must not reach the clipboard"
    );
}

/// tmux passes a pane's UTF-8 through raw and cuts `%output` wherever its read
/// ended. zsh-autosuggestions repaints a line byte by byte, so a wide CJK
/// character arrives as three lines of one byte each — and the next thing zsh
/// sends is a cursor move counted in columns. The character must land on the
/// screen whole and the cursor two columns past it, where tmux has it, or that
/// move redraws the line in the wrong place.
#[test]
fn a_character_split_across_output_lines_reaches_the_screen_whole() {
    let mut parser = Parser::new();
    let mut agg = StateAggregator::with_session_name("m");
    attach(&mut parser, &mut agg);
    let blank = pane_capture(&agg, 20, 0, "");
    feed(&mut parser, &mut agg, &blank);
    let mut feed = |line: &[u8]| {
        if let Some(event) = parser.parse_line(line) {
            agg.step(event);
        }
    };

    let 語 = "語".as_bytes();
    feed("%output %0 \\033[H\\033[2Kab日本".as_bytes());
    for byte in 語 {
        feed(&[b"%extended-output %0 0 : ".as_slice(), &[*byte]].concat());
    }
    // zsh's next move: back over the whole word, counted the way tmux counts.
    feed(b"%output %0 \\033[8D!");

    let state = agg.to_tmux_state();
    let pane = state.panes.iter().find(|p| p.tmux_id == "%0").unwrap();
    let row: String = pane.content[0]
        .iter()
        .map(|cell| cell.char.as_str())
        .collect();
    // Each wide glyph is followed by its continuation cell, which holds no text.
    assert_eq!(row.trim_end(), "!b日本語", "row 0 of the pane");
    assert_eq!(pane.cursor_x, 1, "the cursor, after `!` over column 0");
}
