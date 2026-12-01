//! Real tmux as the oracle. `bin/record-tmux-corpus` records every byte a
//! tmux of a given version wrote on a control-mode connection while a pane
//! printed `tests/corpus/pane-output*.bin` and the commands of
//! `tests/corpus/commands.txt` went in one at a time; it ends with tmux's own
//! `capture-pane` of the screen and its cursor and title. Each recording, in
//! `tests/corpus/tmux-<version>/`, is replayed here: what tmuxy makes of the
//! lines must agree with what tmux itself said they meant (A11 in
//! docs/INVARIANTS.md).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use tmuxy_core::control_mode::{ControlModeEvent, Parser};

mod common_aggregator_props;
use common_aggregator_props::seeded_aggregator;

fn corpus_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/corpus")
}

/// Every recorded tmux version: its name and its transcript.
fn recordings() -> Vec<(String, Vec<u8>)> {
    let mut found: Vec<(String, Vec<u8>)> = std::fs::read_dir(corpus_dir())
        .expect("tests/corpus")
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.is_dir())
        .map(|dir| {
            let name = dir.file_name().unwrap().to_string_lossy().into_owned();
            (name, std::fs::read(dir.join("control-mode.out")).unwrap())
        })
        .collect();
    found.sort();
    assert!(
        !found.is_empty(),
        "no recording in tests/corpus: run bin/record-tmux-corpus"
    );
    found
}

/// The commands the recorder sent, in order (`#go` only marks a moment).
fn commands() -> Vec<String> {
    std::fs::read_to_string(corpus_dir().join("commands.txt"))
        .unwrap()
        .lines()
        .filter(|line| *line != "#go")
        .map(str::to_string)
        .collect()
}

/// A command's reply: its text and whether tmux closed it with `%end`.
struct Reply {
    output: String,
    success: bool,
}

/// What the parser reads out of a transcript, line by line as tmux wrote it.
fn events_of(transcript: &[u8]) -> Vec<ControlModeEvent> {
    let mut parser = Parser::new();
    transcript
        .split(|&b| b == b'\n')
        .filter_map(|line| parser.parse_line(line))
        .collect()
}

/// The reply to each command the recorder sent, by command: the first reply
/// on the connection is to the `new-session` that opened it.
fn replies(events: &[ControlModeEvent], version: &str) -> Vec<(String, Reply)> {
    let mut answers = events.iter().filter_map(|event| match event {
        ControlModeEvent::CommandResponse {
            output, success, ..
        } => Some(Reply {
            output: output.clone(),
            success: *success,
        }),
        _ => None,
    });
    let opening = answers.next().expect("the new-session reply");
    assert!(
        opening.success,
        "{version}: new-session failed: {}",
        opening.output
    );
    let answers: Vec<Reply> = answers.collect();
    let commands = commands();
    assert_eq!(
        answers.len(),
        commands.len(),
        "{version}: one reply per command, in order"
    );
    commands.into_iter().zip(answers).collect()
}

fn reply<'a>(replies: &'a [(String, Reply)], command: &str) -> &'a Reply {
    &replies
        .iter()
        .find(|(sent, _)| sent.starts_with(command))
        .unwrap_or_else(|| panic!("no command starting {command:?}"))
        .1
}

/// tmux's verdict on each command, and its reply text byte for byte: a
/// failing command closes with `%error`, every other with `%end`, and a reply
/// carrying quotes, backslashes and UTF-8 reads back as tmux printed it.
#[test]
fn each_command_gets_the_reply_tmux_wrote() {
    for (version, transcript) in recordings() {
        let replies = replies(&events_of(&transcript), &version);
        for (command, answer) in &replies {
            let failing = command == "no-such-command";
            assert_eq!(
                answer.success, !failing,
                "{version}: {command}: {}",
                answer.output
            );
        }
        assert_eq!(
            reply(&replies, "display -p -t %0 '#{pane_width}").output,
            "80x12"
        );
        assert_eq!(
            reply(&replies, "show -gv").output,
            "a\"b\\c$d é 語 #{x} ;",
            "{version}"
        );
        assert_eq!(
            reply(&replies, "list-windows").output,
            "@0 tab é 語",
            "{version}"
        );
    }
}

/// Notifications keep their UTF-8 and come out where tmux wrote them: the
/// rename's `%window-renamed` before the reply of the command after it.
#[test]
fn a_notification_comes_out_in_the_order_tmux_wrote_it() {
    for (version, transcript) in recordings() {
        let events = events_of(&transcript);
        let renamed = events
            .iter()
            .position(|event| matches!(event, ControlModeEvent::WindowRenamed { name, .. } if name == "tab é 語"))
            .unwrap_or_else(|| panic!("{version}: no %window-renamed with the new name"));
        let listed = events
            .iter()
            .position(|event| matches!(event, ControlModeEvent::CommandResponse { output, .. } if output == "@0 tab é 語"))
            .unwrap_or_else(|| panic!("{version}: no list-windows reply"));
        assert!(
            renamed < listed,
            "{version}: the rename came out after the reply that follows it"
        );
    }
}

/// The bytes the pane printed, wherever tmux cut its `%output` lines (a
/// character written a byte at a time among them), come out whole.
#[test]
fn the_pane_output_comes_out_as_the_program_wrote_it() {
    let printed = [
        std::fs::read(corpus_dir().join("pane-output.bin")).unwrap(),
        std::fs::read(corpus_dir().join("pane-output-bytewise.bin")).unwrap(),
    ]
    .concat();
    for (version, transcript) in recordings() {
        let carried: Vec<u8> = events_of(&transcript)
            .into_iter()
            .filter_map(|event| match event {
                ControlModeEvent::Output { pane_id, content } if pane_id.as_str() == "%0" => {
                    Some(content)
                }
                _ => None,
            })
            .flatten()
            .collect();
        assert!(
            carried == printed,
            "{version}: the pane's bytes changed on the way"
        );
    }
}

/// The screen, cursor and title tmuxy shows for the pane are tmux's own: its
/// `capture-pane`, `cursor_x,cursor_y` and `pane_title` after the output.
#[test]
fn the_pane_shows_what_tmux_shows() {
    for (version, transcript) in recordings() {
        let events = events_of(&transcript);
        let replies = replies(&events, &version);
        let mut agg = seeded_aggregator();
        let mut emulator = vt100::Parser::new(12, 80, 0);
        for event in events {
            if let ControlModeEvent::Output { pane_id, content } = &event {
                if pane_id.as_str() == "%0" {
                    emulator.process(content);
                    agg.step(event);
                }
            }
        }
        let screen = emulator.screen();
        let rows: Vec<String> = screen
            .rows(0, 80)
            .map(|row| row.trim_end().to_string())
            .collect();
        let captured: Vec<String> = reply(&replies, "capture-pane")
            .output
            .split('\n')
            .map(|row| row.trim_end().to_string())
            .collect();
        assert_eq!(
            rows, captured,
            "{version}: the screen differs from tmux's capture"
        );

        let state = agg.to_tmux_state();
        let pane = state
            .panes
            .iter()
            .find(|pane| pane.tmux_id.as_str() == "%0")
            .unwrap();
        assert!(
            *pane.content == tmuxy_core::extract_cells_from_screen(screen),
            "{version}: the pane's cells differ from the emulator fed tmux's bytes"
        );
        let (row, col) = screen.cursor_position();
        let cursor = reply(&replies, "display -p -t %0 '#{cursor_x}")
            .output
            .clone();
        assert_eq!(
            format!("{col},{row}"),
            cursor,
            "{version}: the emulator's cursor"
        );
        assert_eq!(
            format!("{},{}", pane.cursor_x, pane.cursor_y),
            cursor,
            "{version}: the pane's cursor"
        );
        assert_eq!(
            pane.title,
            reply(&replies, "display -p -t %0 '#{pane_title}").output,
            "{version}"
        );
    }
}
