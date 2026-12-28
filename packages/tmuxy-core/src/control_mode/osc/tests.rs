use super::*;

fn parser() -> vt100::Parser<OscRequests> {
    vt100::Parser::new_with_callbacks(24, 80, 0, OscRequests::default())
}

#[test]
fn osc52_writes_the_decoded_text() {
    let mut parser = parser();
    parser.process(b"\x1b]52;c;aGVsbG8=\x07");
    assert_eq!(
        parser.callbacks_mut().take_clipboard(),
        Some("hello".to_string())
    );
    assert_eq!(parser.callbacks_mut().take_clipboard(), None);
}

#[test]
fn osc52_split_across_writes_still_arrives() {
    let mut parser = parser();
    parser.process(b"\x1b]52;c;aGVs");
    parser.process(b"bG8=\x1b\\");
    assert_eq!(
        parser.callbacks_mut().take_clipboard(),
        Some("hello".to_string())
    );
}

#[test]
fn osc0_and_osc2_set_the_title_and_osc1_does_not() {
    let mut parser = parser();
    parser.process(b"\x1b]1;icon\x07");
    assert_eq!(parser.callbacks_mut().take_title(), None);
    parser.process(b"\x1b]0;vim; make\x07");
    assert_eq!(
        parser.callbacks_mut().take_title(),
        Some("vim; make".to_string()),
        "a title keeps its semicolons"
    );
    parser.process(b"\x1b]2;zsh\x1b\\");
    assert_eq!(parser.callbacks_mut().take_title(), Some("zsh".to_string()));
}

#[test]
fn osc_title_and_clipboard_enforce_size_caps() {
    let mut parser = parser();

    let huge_title = format!("\x1b]2;{}é\x07", "a".repeat(MAX_TITLE_BYTES - 1));
    parser.process(huge_title.as_bytes());
    let title = parser.callbacks_mut().take_title().expect("title recorded");
    assert_eq!(title.len(), MAX_TITLE_BYTES - 1);

    let huge_clip = format!(
        "\x1b]52;c;{}\x07",
        "A".repeat(MAX_CLIPBOARD_BASE64_BYTES + 4)
    );
    parser.process(huge_clip.as_bytes());
    assert_eq!(parser.callbacks_mut().take_clipboard(), None);
}

#[test]
fn the_shells_prompt_mark_is_read_and_its_other_marks_are_not() {
    let mut p = parser();
    p.process(b"\x1b]133;A\x07$ make\r\n\x1b]133;B\x07\x1b]133;C\x07ok\r\n\x1b]133;D;2\x07");
    assert_eq!(
        p.callbacks_mut().take_status(),
        vec![StatusEvent::PromptBegan]
    );
}

#[test]
fn a_clipboard_write_at_its_cap_arrives_in_pieces() {
    // The largest write honoured, in the 64 KiB pieces a pane's output
    // comes in: under the parser's OSC cap, so it is read whole.
    let mut parser = parser();
    let text = "a".repeat(MAX_CLIPBOARD_BASE64_BYTES / 4 * 3);
    let b64 = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &text);
    assert!(b64.len() <= MAX_CLIPBOARD_BASE64_BYTES);
    let osc = format!("\x1b]52;c;{b64}\x07");
    for piece in osc.as_bytes().chunks(64 * 1024) {
        parser.process(piece);
    }
    assert_eq!(parser.callbacks_mut().take_clipboard(), Some(text));
}

#[test]
fn an_osc_past_the_parsers_cap_is_dropped_and_the_text_after_it_drawn() {
    // A stream that opens an OSC and never ends it must not grow the
    // parser for as long as it runs: past the cap the OSC is let go, its
    // terminator included, and what follows is read as usual.
    let mut parser = parser();
    parser.process(b"\x1b]2;");
    let piece = vec![b'y'; 64 * 1024];
    for _ in 0..=vt100::MAX_OSC_BYTES / piece.len() {
        parser.process(&piece);
    }
    parser.process(b"\x07after");
    assert_eq!(parser.callbacks_mut().take_title(), None);
    assert_eq!(parser.screen().contents(), "after");
    // The next OSC is read as any other.
    parser.process(b"\x1b]2;zsh\x1b\\");
    assert_eq!(parser.callbacks_mut().take_title(), Some("zsh".to_string()));
}

#[test]
fn an_osc_past_the_cap_ended_by_esc_leaves_the_escape_after_it() {
    let mut parser = parser();
    let mut long = b"\x1b]2;".to_vec();
    long.resize(vt100::MAX_OSC_BYTES + 16, b'y');
    long.extend_from_slice(b"\x1b\\\x1b[31mred");
    parser.process(&long);
    assert_eq!(parser.callbacks_mut().take_title(), None);
    assert_eq!(parser.screen().contents(), "red");
    let cell = parser.screen().cell(0, 0).expect("a cell");
    assert_eq!(cell.fgcolor(), vt100::Color::Idx(1));
}
