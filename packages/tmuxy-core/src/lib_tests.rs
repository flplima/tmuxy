use super::*;

#[test]
fn window_type_round_trip() {
    for ty in [
        WindowType::Tab,
        WindowType::Float,
        WindowType::SidebarLeft,
        WindowType::SidebarRight,
        WindowType::Hidden,
    ] {
        let s = ty.as_str();
        assert_eq!(WindowType::parse(s), Some(ty));
    }
    assert_eq!(WindowType::parse("workspace"), None);
    assert_eq!(WindowType::parse(""), None);
}

#[test]
fn a_pane_delta_is_empty_only_when_nothing_changed() {
    assert!(PaneDelta::default().is_empty());

    // Clearing is a change too: this is what answering the question, and
    // an agent unsetting its state on exit, look like on the wire.
    let cleared = PaneDelta {
        pane_ask: Some(None),
        ..Default::default()
    };
    assert!(!cleared.is_empty(), "clearing a question must be emitted");

    let content_only = PaneDelta {
        content: Some(std::collections::HashMap::new()),
        ..Default::default()
    };
    assert!(!content_only.is_empty());
}

/// `is_empty` reads the serialized form rather than naming fields, so a field
/// added later is covered too; this walks the ones that exist today.
#[test]
fn every_pane_delta_field_makes_it_non_empty() {
    let all_fields = serde_json::json!({
        "window_id": "@1",
        "cursor_x": 1,
        "cursor_y": 2,
        "width": 80,
        "height": 24,
        "x": 0,
        "y": 1,
        "active": true,
        "command": "zsh",
        "title": "t",
        "border_title": "b",
        "group_id": "g5",
        "pane_state": "working",
        "pane_ask": "eyJ0b2tlbiI6ImExIn0=",
        "in_mode": true,
        "copy_cursor_x": 1,
        "copy_cursor_y": 2,
        "alternate_on": true,
        "mouse_any_flag": true,
        "marked": true,
        "history_size": 10,
        "selection_present": true,
        "selection_start_x": 1,
        "selection_start_y": 2,
        "images": [],
        "cursor_shape": 2,
        "cursor_hidden": true,
    });
    let keys: Vec<String> = all_fields
        .as_object()
        .unwrap()
        .keys()
        .map(|k| k.to_string())
        .collect();

    for key in &keys {
        let one = serde_json::json!({ key.as_str(): all_fields[key].clone() });
        let delta: PaneDelta = serde_json::from_value(one).unwrap();
        assert!(
            !delta.is_empty(),
            "a delta carrying only `{key}` was dropped"
        );
    }
}

#[test]
fn every_window_delta_field_makes_it_non_empty() {
    assert!(WindowDelta::default().is_empty());

    let all_fields = serde_json::json!({
        "index": 2,
        "name": "shell",
        "active": true,
        "window_type": "float",
        "float_parent": "@1",
        "float_width": 80,
        "float_height": 24,
        "float_drawer": "bottom",
        "float_bg": "dim",
        "float_noheader": true,
        "sidebar_cols": 30,
        "sidebar_hidden": true,
        "collapsible": true,
        "zoomed": true,
        "active_pane_id": "%3",
        "pane_tree": { "vertical": true, "children": ["%1", "%3"] },
    });
    let fields = all_fields.as_object().unwrap();

    for (key, value) in fields {
        let one = serde_json::json!({ key.as_str(): value.clone() });
        let delta: WindowDelta = serde_json::from_value(one).unwrap();
        assert!(
            !delta.is_empty(),
            "a delta carrying only `{key}` was dropped"
        );
    }

    // Clearing a nested option is a change too: `float_parent: null` is
    // how a float that re-docks reaches the client.
    let cleared = WindowDelta {
        float_parent: Some(None),
        ..Default::default()
    };
    assert!(!cleared.is_empty(), "clearing a field must be emitted");
}

mod vt100_capture_test {
    #[test]
    fn test_sgr_dim_faint_propagates_to_cell_style() {
        // SGR 2 (faint) is how Claude Code's TUI draws autosuggestions;
        // vt100 0.15 silently dropped it.
        let bytes = b"\x1b[2mdim\x1b[22m bright\x1b[2mD\x1b[0mP";
        let mut terminal = vt100::Parser::new(1, 32, 0);
        terminal.process(bytes);

        let cells = crate::extract_cells_from_screen(terminal.screen());
        let row = &cells[0];

        let is_dim = |col: usize| {
            row.get(col)
                .expect("cell present")
                .style
                .as_ref()
                .is_some_and(|s| s.dim)
        };

        assert!(is_dim(0), "'d' should be dim");
        assert!(is_dim(1), "'i' should be dim");
        assert!(is_dim(2), "'m' should be dim");
        assert!(!is_dim(4), "'b' (in 'bright') should not be dim");
        assert!(!is_dim(9), "'t' (end of 'bright') should not be dim");
        assert!(is_dim(10), "'D' after re-enabling SGR 2 should be dim");
        assert!(!is_dim(11), "'P' after SGR 0 should not be dim");
    }

    /// Feed `text` to a fresh 1×20 emulator and return the cursor column plus
    /// the non-empty cell contents in order — the shape tmux's grid would have
    /// (`screen_write_combine`), which is the oracle for these cases: tmux
    /// reports `#{cursor_x}` from ITS grid, so any width disagreement here
    /// shows up as text drifting off the grid in the browser.
    fn combined_cells(text: &str) -> (u16, Vec<String>) {
        let mut terminal = vt100::Parser::new(1, 20, 0);
        terminal.process(text.as_bytes());
        let screen = terminal.screen();
        let (_, col) = screen.cursor_position();
        let cells = (0..20)
            .filter_map(|c| screen.cell(0, c))
            .filter(|cell| cell.has_contents())
            .map(|cell| cell.contents().to_string())
            .collect();
        (col, cells)
    }

    #[test]
    fn zwj_sequence_is_one_wide_cell() {
        // 👩 + ZWJ + 💻: tmux joins the character after a ZWJ into the same
        // cell, so the sequence is one 2-column glyph — not 👩 + 💻 (4 columns).
        let (col, cells) = combined_cells("👩\u{200D}💻X");
        assert_eq!(col, 3);
        assert_eq!(cells, vec!["👩\u{200D}💻", "X"]);
    }

    #[test]
    fn zwj_sequence_that_outgrows_the_cell_starts_a_new_character() {
        // 👨‍👩‍👧‍👦 is 25 bytes; the cell holds 22, so the last member is
        // written as its own wide character (tmux: same rule, 21-byte cells).
        let (col, cells) = combined_cells("👨\u{200D}👩\u{200D}👧\u{200D}👦X");
        assert_eq!(col, 5);
        assert_eq!(cells, vec!["👨\u{200D}👩\u{200D}👧\u{200D}", "👦", "X"]);
    }

    #[test]
    fn skin_tone_modifier_joins_its_emoji() {
        // U+1F3FD is itself East Asian Wide; without the tmux rule it would
        // take two more columns after 👍.
        let (col, cells) = combined_cells("👍\u{1F3FD}X");
        assert_eq!(col, 3);
        assert_eq!(cells, vec!["👍\u{1F3FD}", "X"]);
    }

    #[test]
    fn skin_tone_modifier_after_a_non_emoji_is_its_own_character() {
        let (col, cells) = combined_cells("a\u{1F3FD}X");
        assert_eq!(col, 4);
        assert_eq!(cells, vec!["a", "\u{1F3FD}", "X"]);
    }

    #[test]
    fn variation_selector_widens_its_character() {
        // ❤ + VS16 is a 2-column cell, as tmux has it: its
        // `variation-selector-always-wide` defaults to on (tmux 3.7c puts the
        // cursor at column 3 after it). A 1-column cell here left every later
        // cell a column short of tmux's grid.
        let (col, cells) = combined_cells("\u{2764}\u{FE0F}X");
        assert_eq!(col, 3);
        assert_eq!(cells, vec!["\u{2764}\u{FE0F}", "X"]);
    }

    fn row_backgrounds(text: &str) -> Vec<(String, Option<crate::CellColor>)> {
        let mut terminal = vt100::Parser::new(1, 20, 0);
        terminal.process(text.as_bytes());
        crate::extract_cells_from_screen(terminal.screen())[0]
            .iter()
            .map(|cell| {
                let bg = cell.style.as_ref().and_then(|s| s.bg.clone());
                (cell.char.clone(), bg)
            })
            .collect()
    }

    #[test]
    fn a_wide_character_paints_its_continuation_in_its_own_background() {
        // An editor's cursor line is a coloured row. The half of ✅ that lies
        // in the second column used to be cleared to the default background,
        // so the row showed a black hole beside every wide glyph on it.
        let cells = row_backgrounds("\x1b[48;5;237m\u{2705}X");
        assert_eq!(
            cells[0],
            ("\u{2705}".to_string(), Some(crate::CellColor::Indexed(237)))
        );
        assert_eq!(
            cells[1],
            (String::new(), Some(crate::CellColor::Indexed(237)))
        );
        assert_eq!(
            cells[2],
            ("X".to_string(), Some(crate::CellColor::Indexed(237)))
        );
    }

    #[test]
    fn a_wide_characters_continuation_is_an_empty_cell_and_a_typed_space_is_not() {
        // The second column of 日 is a cell of its own, so the row keeps
        // tmux's columns, and it holds no text, so a copy of the row is
        // what was printed: `日本語abc`, not `日 本 語 abc`.
        let chars = |text: &str| -> Vec<String> {
            row_backgrounds(text).into_iter().map(|(c, _)| c).collect()
        };
        assert_eq!(
            chars("日本語abc"),
            ["日", "", "本", "", "語", "", "a", "b", "c"]
        );
        assert_eq!(
            chars("\u{2705} done"),
            ["\u{2705}", "", " ", "d", "o", "n", "e"]
        );
    }

    #[test]
    fn a_character_widened_by_what_follows_keeps_its_background_too() {
        // A flag is two narrow indicators until the second arrives and widens
        // the first — a separate path that cleared the new half the same way.
        let cells = row_backgrounds("\x1b[48;5;237m\u{1F1FA}\u{1F1F8}X");
        assert_eq!(
            cells[1],
            (String::new(), Some(crate::CellColor::Indexed(237)))
        );
        assert_eq!(
            cells[2],
            ("X".to_string(), Some(crate::CellColor::Indexed(237)))
        );
    }

    #[test]
    fn regional_indicator_pair_is_one_wide_cell() {
        // 🇺🇸: two 1-column indicators become one 2-column flag; a third
        // indicator starts a new (unpaired) flag cell.
        let (col, cells) = combined_cells("\u{1F1FA}\u{1F1F8}\u{1F1E9}X");
        assert_eq!(col, 4);
        assert_eq!(cells, vec!["\u{1F1FA}\u{1F1F8}", "\u{1F1E9}", "X"]);
        let screen_cells = {
            let mut terminal = vt100::Parser::new(1, 20, 0);
            terminal.process("\u{1F1FA}\u{1F1F8}".as_bytes());
            let screen = terminal.screen();
            (
                screen.cell(0, 0).unwrap().is_wide(),
                screen.cell(0, 1).unwrap().is_wide_continuation(),
            )
        };
        assert_eq!(screen_cells, (true, true));
    }

    #[test]
    fn hangul_filler_and_dangling_joiners_are_dropped() {
        // U+3164 is ignored outright; a ZWJ / VS16 at column 0 has nothing to
        // attach to and is discarded rather than drawn.
        let (col, cells) = combined_cells("\u{3164}\u{200D}\u{FE0F}X");
        assert_eq!(col, 1);
        assert_eq!(cells, vec!["X"]);
    }

    #[test]
    fn combining_mark_joins_a_wide_character_through_its_continuation() {
        // The cell before the cursor is 中's continuation half; the accent
        // must land on 中 itself.
        let (col, cells) = combined_cells("中\u{0301}X");
        assert_eq!(col, 3);
        assert_eq!(cells, vec!["中\u{0301}", "X"]);
    }
}

/// A pane's content is kept between updates, so a line holds only the cells
/// it shows: a short or blank row does not keep a whole row's worth of room.
#[test]
fn an_extracted_line_keeps_no_room_beyond_its_cells() {
    let mut parser = vt100::Parser::new(5, 200, 0);
    parser.process(b"hi\r\n");
    let lines = extract_cells_from_screen(parser.screen());
    assert_eq!(lines[0].len(), 2);
    assert!(
        lines[0].capacity() < 200,
        "capacity {}",
        lines[0].capacity()
    );
    assert!(lines[1].is_empty());
    assert!(
        lines[1].capacity() < 200,
        "capacity {}",
        lines[1].capacity()
    );
}

/// Control mode reads a command per line: a value holding a newline (a
/// multi-line clipboard) must stay on one, or what follows it runs as a
/// command of its own.
#[test]
fn a_quoted_value_never_spans_two_command_lines() {
    assert_eq!(crate::tmux_quote("it's"), r"'it'\''s'");
    let quoted = crate::tmux_quote("a\nkill-server\r$HOME \"x\"");
    assert!(!quoted.contains(['\n', '\r']), "{quoted}");
    assert_eq!(quoted, r#""a\012kill-server\015\$HOME \"x\"""#);
    assert_eq!(
        crate::tmux_double_quoted("~root/dir\u{009b}201~"),
        r#""\176root/dir\302\233201~""#
    );
}

/// Where a row's line ends is the emulator's to say, not the row's length: a
/// rule drawn to the edge and then a newline ends its line, a path longer
/// than the pane runs on. The mark rides on the row's last cell.
mod wrap_marks {
    use crate::{extract_cells_from_screen, parse_scrollback_to_cells, TerminalLine};

    fn screen(width: u16, height: u16, output: &str) -> Vec<TerminalLine> {
        let mut parser = vt100::Parser::new(height, width, 0);
        parser.process(output.as_bytes());
        extract_cells_from_screen(parser.screen())
    }

    fn text(row: &TerminalLine) -> String {
        row.iter().map(|c| c.char.as_str()).collect()
    }

    fn mark(row: &TerminalLine) -> Option<bool> {
        row.last().and_then(|c| c.wrapped)
    }

    #[test]
    fn a_full_width_row_followed_by_a_newline_is_not_wrapped() {
        let rows = screen(10, 3, "==========\r\nNEXT_LINE");
        assert_eq!(text(&rows[0]), "==========");
        assert_eq!(mark(&rows[0]), Some(false));
        assert!(rows[0][..9].iter().all(|c| c.wrapped.is_none()));
        assert_eq!(mark(&rows[1]), None, "a row short of the edge has no mark");
    }

    #[test]
    fn a_row_that_overflows_is_wrapped_and_keeps_its_last_space() {
        // The space in the last column is the line's own: a copy that joins
        // the two rows needs it between the words.
        let rows = screen(10, 3, "/srv/data q3.csv");
        assert_eq!(text(&rows[0]), "/srv/data ");
        assert_eq!(mark(&rows[0]), Some(true));
        assert_eq!(text(&rows[1]), "q3.csv");
        assert_eq!(mark(&rows[1]), None);
    }

    #[test]
    fn a_joined_capture_fills_a_row_for_each_row_it_wrapped_over() {
        // `capture-pane -J` sends a wrapped row and the next as one line.
        let rows = parse_scrollback_to_cells("==========\nNEXT_LINE\n/srv/data q3.csv\nlast\n", 10);
        let texts: Vec<String> = rows.iter().map(text).collect();
        assert_eq!(
            texts,
            ["==========", "NEXT_LINE", "/srv/data ", "q3.csv", "last"]
        );
        assert_eq!(mark(&rows[0]), Some(false));
        assert_eq!(mark(&rows[2]), Some(true));
    }

    #[test]
    fn a_joined_captures_last_row_is_not_said_to_end_its_line() {
        // Control mode ends every capture with one newline, wrapped or not.
        let rows = parse_scrollback_to_cells("==========\n", 10);
        assert_eq!(rows.len(), 1);
        assert_eq!(mark(&rows[0]), None);
    }

    #[test]
    fn the_mark_is_on_the_wire_only_where_it_is_known() {
        let rows = screen(10, 3, "==========\r\n/srv/data q3.csv");
        let json = serde_json::to_string(&rows[0][9]).unwrap();
        assert_eq!(json, r#"{"c":"=","w":false}"#);
        let json = serde_json::to_string(&rows[1][9]).unwrap();
        assert_eq!(json, r#"{"c":" ","w":true}"#);
        let json = serde_json::to_string(&rows[2][0]).unwrap();
        assert_eq!(json, r#"{"c":"q"}"#);
    }
}
