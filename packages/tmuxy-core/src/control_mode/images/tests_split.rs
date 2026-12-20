//! The image parser reads a pane's output in the pieces tmux cut it into,
//! wherever its reads ended: the same bytes cut anywhere must read as they
//! do whole. The parser fuzzer's split-output property found each case here.

use super::*;

/// An escape string is cut short by any escape but ST, as a terminal reads
/// it: what comes after is the terminal's, never held as part of a picture.
/// Found by the parser fuzzer (`ESC ] ESC T M` showed `M` or nothing,
/// depending on where tmux's `%output` lines happened to end).
#[test]
fn an_escape_string_cut_short_holds_back_nothing_after_it() {
    // What reached the terminal, then what is still held for the next
    // chunk: the same bytes in the same order however the input was cut.
    let passed = |chunks: &[&[u8]]| {
        let mut parser = ImageParser::new();
        let mut out = Vec::new();
        for chunk in chunks {
            let result = parser.process(chunk);
            assert!(result.new_images.is_empty());
            out.extend(result.clean_bytes);
        }
        out.extend(&parser.held);
        out.extend(&parser.pending);
        out
    };
    let fuzzed: &[u8] = b"\x1b]\x1bTM";
    assert_eq!(passed(&[fuzzed]), fuzzed);
    // An escape before a wrapper cut off at the line's end keeps its place
    // ahead of the wrapper when both are held (fuzzer: ESC ] ESC Ptmux;0 ESC \).
    let before_wrapper: &[u8] = b"\x1b]\x1bPtmux;0\x1b\\";
    let whole = passed(&[before_wrapper]);
    for cut in 1..before_wrapper.len() {
        let split = passed(&[&before_wrapper[..cut], &before_wrapper[cut..]]);
        assert_eq!(split, whole, "cut at {cut}");
    }
    // A stray OSC start, then colored output with no BEL or ST anywhere.
    let stray: &[u8] = b"\x1b]\x1b[31mhello\x1b[0m";
    assert_eq!(passed(&[stray]), stray);
    assert_eq!(passed(&[&stray[..2], &stray[2..]]), stray);
    // CAN cancels a string as an ESC does (fuzzer: ESC ] CAN TAB ESC Ptmux;).
    let cancelled: &[u8] = b"\x1b]\x18\t\x1bPtmux;";
    let whole = passed(&[cancelled]);
    assert!(whole.starts_with(b"\x1b]\x18\t"));
    for cut in 1..cancelled.len() {
        let split = passed(&[&cancelled[..cut], &cancelled[cut..]]);
        assert_eq!(split, whole, "cut at {cut}");
    }
    // A held escape that came out of a wrapper is not unwrapped again when
    // the next chunk arrives (fuzzer: ; ESC Ptmux; ESC Ptmux; ESC \ ESC c).
    let unwrapped_twice: &[u8] = b";\x1bPtmux;\x1bPtmux;\x1b\\\x1bc";
    let whole = passed(&[unwrapped_twice]);
    assert!(whole.ends_with(b"\x1bc"), "{whole:?}");
    for cut in 1..unwrapped_twice.len() {
        let split = passed(&[&unwrapped_twice[..cut], &unwrapped_twice[cut..]]);
        assert_eq!(split, whole, "cut at {cut}");
    }
    // A sixel and a kitty picture cut short: their text reaches the terminal.
    let sixel: &[u8] = b"\x1bPq#0;2;0;0;0\x1b[31mtext\x1b\\";
    assert!(passed(&[sixel]).windows(4).any(|w| w == b"text"));
    let kitty: &[u8] = b"\x1b_Ga=T,f=100;\x1b[31mtext\x1b\\";
    assert!(passed(&[kitty]).windows(4).any(|w| w == b"text"));
}

/// tmux's passthrough wrapper doubles every ESC inside it, so a wrapped
/// picture is full of ESC ESC: none of them may count as cutting the
/// string short. Cut anywhere, it reads as if it came whole.
#[test]
fn a_wrapped_picture_cut_at_any_byte_reads_as_if_whole() {
    let b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptV";
    let inner = format!("\x1b_Ga=T,f=100,c=4,r=2;{b64}\x1b\\");
    let wrapped = format!("a\x1bPtmux;{}\x1b\\b", inner.replace('\x1b', "\x1b\x1b"));
    let bytes = wrapped.as_bytes();
    let read = |chunks: &[&[u8]]| {
        let mut parser = ImageParser::new();
        let (mut clean, mut images) = (Vec::new(), 0);
        for chunk in chunks {
            let result = parser.process(chunk);
            clean.extend(result.clean_bytes);
            images += result.new_images.len();
        }
        (clean, images, parser.placements.len())
    };
    let whole = read(&[bytes]);
    assert_eq!(whole, (b"a\x1b\\b".to_vec(), 1, 1));
    let failing: Vec<usize> = (1..bytes.len())
        .filter(|&cut| read(&[&bytes[..cut], &bytes[cut..]]) != whole)
        .collect();
    assert!(
        failing.is_empty(),
        "cuts that differ: {failing:?} of {}",
        bytes.len()
    );
}

/// A chunk that ends on the ESC of a wrapper's start, after an escape held
/// from an earlier wrapper, keeps that ESC with the raw bytes: the next
/// chunk's `Ptmux;` completes the wrapper and the picture inside it draws,
/// as when the whole stream comes at once.
#[test]
fn a_wrapper_started_at_a_chunk_end_after_a_held_escape_still_unwraps() {
    let wrap = |inner: &str| format!("\x1bPtmux;{}\x1b\\", inner.replace('\x1b', "\x1b\x1b"));
    let b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptV";
    let picture = wrap(&format!("\x1b_Ga=T,f=100,c=4,r=2;{b64}\x1b\\"));
    let first = wrap("\x1b]1");
    let second = "; a\x1b";
    let third = &picture[1..];
    let read = |chunks: &[&[u8]]| {
        let mut parser = ImageParser::new();
        let images: usize = chunks
            .iter()
            .map(|chunk| parser.process(chunk).new_images.len())
            .sum();
        (images, parser.placements.len())
    };
    let whole = format!("{first}{second}{third}");
    assert_eq!(read(&[whole.as_bytes()]), (1, 1));
    assert_eq!(
        read(&[first.as_bytes(), second.as_bytes(), third.as_bytes()]),
        (1, 1)
    );
}

/// A picture's escape taken out of the stream still ends the sequence the
/// terminal was in when it came, as its own ESC would have: what follows it
/// is text, not the end of that sequence. Found by the parser fuzzer (an ESC
/// then a DCS ate the `;` after it when the output came whole, and printed it
/// when tmux cut the line after the BEL).
#[test]
fn a_stripped_escape_ends_the_sequence_it_cut_short() {
    let screen = |chunks: &[&[u8]]| {
        let mut parser = ImageParser::new();
        let mut terminal = vt100::Parser::new(4, 20, 0);
        for chunk in chunks {
            terminal.process(&parser.process(chunk).clean_bytes);
        }
        (
            terminal.screen().contents(),
            terminal.screen().cursor_position(),
        )
    };
    let cases: [(&[u8], &str); 3] = [
        // The fuzzer's: ESC, then a DCS that is no picture, then text.
        (b"\x1b\x1bP\x07\x1b\\;", ";"),
        // A CSI's parameters, then a kitty command: `m` is text, not SGR.
        (b"\x1b[1\x1b_Ga=d\x1b\\m", "m"),
        // An iTerm2 escape between a character and REP: nothing to repeat.
        (b"x\x1b]1337;Custom=1\x07\x1b[3b", "x"),
    ];
    for (bytes, shown) in cases {
        let whole = screen(&[bytes]);
        assert_eq!(whole.0, shown, "{bytes:?}");
        for cut in 1..bytes.len() {
            let split = screen(&[&bytes[..cut], &bytes[cut..]]);
            assert_eq!(split, whole, "{bytes:?} cut at {cut}");
        }
    }
}

/// A DCS ends at a C1 ST (the one byte 0x9C) once its introducer's final
/// byte has opened its data, as vt100 reads it, so the text after it is
/// printed. Read as part of the picture, that text was dropped when the
/// output came whole and printed when tmux cut it after the ST (fuzzer:
/// ESC P q 1000… NUL 0x9C … BEL … SP ESC \, the space printed or not).
#[test]
fn a_dcs_ends_at_a_c1_st_as_the_terminal_reads_it() {
    let screen = |chunks: &[&[u8]]| {
        let mut images = ImageParser::new();
        let mut terminal = vt100::Parser::new(4, 20, 0);
        for chunk in chunks {
            terminal.process(&images.process(chunk).clean_bytes);
        }
        terminal.screen().contents()
    };
    // The picture's row, then the text on the line below it.
    let ended: &[u8] = b"\x1bPq#0~~\x9chi\x07!\x1b\\";
    assert_eq!(screen(&[ended]), "\nhi!");
    for cut in 1..ended.len() {
        assert_eq!(
            screen(&[&ended[..cut], &ended[cut..]]),
            "\nhi!",
            "cut at {cut}"
        );
    }
    // In the introducer it ends nothing; nor in an OSC or an APC.
    for not_ended in [
        &b"\x1bP1\x9cq#0~~hi\x1b\\"[..],
        b"\x1b]1337;File=:\x9chi\x1b\\",
        b"\x1b_Ga=T;\x9chi\x1b\\",
    ] {
        assert_eq!(screen(&[not_ended]), "", "{not_ended:?}");
    }
}

/// A BEL ends an OSC, not a DCS: a Sixel cut after a BEL in its body is held
/// for the rest and read whole, so the picture takes its row however tmux cut
/// the output (fuzzer: ESC P q BEL NUL CR LF ESC \, cut after the BEL).
#[test]
fn a_sixel_cut_after_a_bel_is_read_whole() {
    let screen = |chunks: &[&[u8]]| {
        let mut images = ImageParser::new();
        let mut terminal = vt100::Parser::new(4, 20, 0);
        for chunk in chunks {
            terminal.process(&images.process(chunk).clean_bytes);
        }
        (
            terminal.screen().contents(),
            terminal.screen().cursor_position(),
        )
    };
    let sixel: &[u8] = b"\x1bPq#0~~\x07~~\x1b\\hi";
    let whole = screen(&[sixel]);
    assert_eq!(whole, ("\nhi".to_string(), (1, 2)));
    for cut in 1..sixel.len() {
        let split = screen(&[&sixel[..cut], &sixel[cut..]]);
        assert_eq!(split, whole, "cut at {cut}");
    }
}

/// A C1 ST ends a DCS, not an OSC: an iTerm picture's escape held at a
/// chunk's end stays held through one, to the BEL that ends it, as when the
/// output comes whole. Found by the split property below (one byte per
/// chunk passed the escape to the terminal raw; whole, it was taken out).
#[test]
fn a_c1_st_does_not_let_a_held_osc_out_early() {
    let osc: &[u8] = b"\x1b]1337;File=inline=1:\x9c\x07";
    let whole = read_in(&[osc]);
    assert_eq!(whole.0, STRIPPED_ESCAPE);
    for cut in 1..osc.len() {
        assert_eq!(read_in(&[&osc[..cut], &osc[cut..]]), whole, "cut at {cut}");
    }
    let bytewise: Vec<&[u8]> = osc.chunks(1).collect();
    assert_eq!(read_in(&bytewise), whole);
}

/// A chunk that ends inside a wrapper's own prefix (`ESC P`, `ESC Ptm`)
/// holds it, so its ESC does not abort an escape held from before: the
/// wrapper's payload ends that escape, as when the output comes whole.
/// Found by the split property below.
#[test]
fn a_wrapper_cut_inside_its_prefix_does_not_abort_a_held_escape() {
    let stream: &[u8] =
        b"\x1b]1337;File=inline=1:\x1bPtmux;\x07\x1b_Gf=100,a=T,c=4,r=2;iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptV\x1b\\";
    let whole = read_in(&[stream]);
    for cut in 1..stream.len() {
        assert_eq!(
            read_in(&[&stream[..cut], &stream[cut..]]),
            whole,
            "cut at {cut}"
        );
    }
    let bytewise: Vec<&[u8]> = stream.chunks(1).collect();
    assert_eq!(read_in(&bytewise), whole);
}

/// A screen switch or clear that tmux cut across `%output` lines still
/// takes the screen's pictures with it: an unfinished CSI is held for its
/// final byte, and a cursor home in an earlier line still counts before an
/// erase-below. Found by `fuzz_parsers.rs`'s split property.
#[test]
fn a_screen_switch_or_clear_cut_across_lines_still_takes_the_pictures() {
    let picture =
        "\x1b]1337;File=inline=1;width=4;height=2:iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptV\x07";
    for after in ["\x1b[?1049h", "\x1b[2J", "\x1b[H\x1b[J"] {
        let stream = format!("{picture}{after}");
        let stream = stream.as_bytes();
        let whole = read_in(&[stream]);
        assert_eq!(whole.2, "[]", "{after:?} leaves no picture on the screen");
        for cut in picture.len()..stream.len() {
            assert_eq!(
                read_in(&[&stream[..cut], &stream[cut..]]),
                whole,
                "{after:?} cut at {cut}"
            );
        }
    }
    // A CSI or an ESC that a cut-off wrapper follows is ended by the
    // wrapper's ESC, not held: the terminal reads the title it ends.
    for aborted in [&b"\x1b]0; \x1b[\x1bPtmux;"[..], b"\x1b]0; \x1b\x1bPtmux;"] {
        let bytewise: Vec<&[u8]> = aborted.chunks(1).collect();
        assert_eq!(read_in(&bytewise), read_in(&[aborted]), "{aborted:?}");
    }
}

/// Pieces of every image protocol's framing, whole pictures among them, for
/// the split property below: cut anywhere, they must read as they do whole.
const IMAGE_FRAGMENTS: &[&[u8]] = &[
    b"\x1b]1337;File=inline=1;width=4;height=2:iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptV\x07",
    b"\x1b]1337;File=inline=1:",
    b"\x1b_Gf=100,a=T,c=4,r=2;iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptV\x1b\\",
    b"\x1b_Ga=T,f=100,i=7,m=1;iVBORw0KGgoAAAANSUhEUg",
    b"\x1b_Gm=0;AAAAEAAAABCAAAAAA6fptV\x1b\\",
    b"\x1bPq#0;2;100;0;0#0~~\x1b\\",
    b"\x1bPq",
    b"\x1bPtmux;",
    b"\x1b\x1b",
    b"\x1b\\",
    b"\x1b",
    b"\x07",
    b"\x18",
    b"\x9c",
    b"\x1b[31m",
    "語".as_bytes(),
    b"\xe8\xaa",
    b"\r\n",
];

fn image_stream() -> impl proptest::strategy::Strategy<Value = Vec<u8>> {
    use proptest::prelude::*;
    let part = prop_oneof![
        3 => prop::sample::select(IMAGE_FRAGMENTS).prop_map(<[u8]>::to_vec),
        1 => prop::collection::vec(any::<u8>(), 0..16),
    ];
    prop::collection::vec(part, 0..24).prop_map(|parts| parts.concat())
}

/// What the parser made of `chunks`: the bytes that reached the terminal and
/// what it still holds for the next chunk, in stream order, then every
/// picture and placement it read.
fn read_in(chunks: &[&[u8]]) -> (Vec<u8>, String, String) {
    let mut parser = ImageParser::new();
    let (mut passed, mut images) = (Vec::new(), Vec::new());
    for chunk in chunks {
        let result = parser.process(chunk);
        passed.extend(result.clean_bytes);
        images.extend(result.new_images);
    }
    passed.extend(&parser.held);
    passed.extend(&parser.pending);
    (
        passed,
        format!("{images:?}"),
        format!("{:?}", parser.placements),
    )
}

proptest::proptest! {
    #![proptest_config(proptest::prelude::ProptestConfig::with_cases(
        std::env::var("TMUXY_FUZZ_CASES").ok().and_then(|n| n.parse().ok()).unwrap_or(64)
    ))]

    /// A11: the image parser is a function of the bytes, never of where
    /// tmux's `%output` lines cut them.
    #[test]
    fn image_parsing_is_the_same_wherever_the_output_is_cut(
        bytes in image_stream(),
        cuts in proptest::collection::vec(proptest::prelude::any::<proptest::sample::Index>(), 0..6),
    ) {
        let mut points: Vec<usize> = cuts.iter().map(|cut| cut.index(bytes.len() + 1)).collect();
        points.sort_unstable();
        points.dedup();
        let mut pieces: Vec<&[u8]> = Vec::new();
        let mut from = 0;
        for point in points.into_iter().chain([bytes.len()]) {
            pieces.push(&bytes[from..point]);
            from = point;
        }
        proptest::prop_assert_eq!(read_in(&[&bytes]), read_in(&pieces));
        let bytewise: Vec<&[u8]> = bytes.chunks(1).collect();
        proptest::prop_assert_eq!(read_in(&[&bytes]), read_in(&bytewise));
    }
}

/// Valid PNG header (100x100 RGB) padded to `payload_bytes` so `inspect`
/// accepts it and base64 spans dozens of `%output` chunks.
fn png_of_size(payload_bytes: usize) -> Vec<u8> {
    let mut png = Vec::with_capacity(payload_bytes + 64);
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR");
    png.extend_from_slice(&100u32.to_be_bytes());
    png.extend_from_slice(&100u32.to_be_bytes());
    png.extend_from_slice(&[8, 2, 0, 0, 0, 0, 0, 0, 0]);
    png.extend_from_slice(&(payload_bytes as u32).to_be_bytes());
    png.extend_from_slice(b"tEXt");
    png.resize(png.len() + payload_bytes, b'x');
    png.extend_from_slice(&[0, 0, 0, 0, 0, 0, 0, 0]);
    png.extend_from_slice(b"IEND\0\0\0\0");
    png
}

/// A 35 KB bare iTerm2 OSC 1337 PNG split across realistic ~1 KB `%output`
/// chunks decodes cleanly with both BEL and ST terminators, identically to
/// the same image wrapped in tmux DCS passthrough.
#[test]
fn a_35kb_bare_iterm2_image_decodes_across_chunks_like_passthrough() {
    use base64::Engine;
    let png = png_of_size(35 * 1024);
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
    let bare_bel = format!("\x1b]1337;File=inline=1;width=10;height=5:{b64}\x07");
    let bare_st = format!("\x1b]1337;File=inline=1;width=10;height=5:{b64}\x1b\\");
    let wrapped_bel = format!("\x1bPtmux;{}\x1b\\", bare_bel.replace('\x1b', "\x1b\x1b"));
    let wrapped_st = format!("\x1bPtmux;{}\x1b\\", bare_st.replace('\x1b', "\x1b\x1b"));

    let decode_chunked = |input: &str, chunk_size: usize| {
        let mut parser = ImageParser::new();
        let mut clean = Vec::new();
        let mut images = Vec::new();
        for chunk in input.as_bytes().chunks(chunk_size) {
            let res = parser.process(chunk);
            clean.extend(res.clean_bytes);
            images.extend(res.new_images);
        }
        (clean, images, parser.placements, parser.full_scans)
    };

    let expected_placement = ImagePlacement {
        id: 0,
        row: 0,
        col: 0,
        width_cells: 10,
        height_cells: 5,
        protocol: ImageProtocol::ITerm2,
        stretch: false,
    };

    for (label, input) in [
        ("bare BEL", &bare_bel),
        ("bare ST", &bare_st),
        ("wrapped BEL", &wrapped_bel),
        ("wrapped ST", &wrapped_st),
    ] {
        let (clean, images, placements, scans) = decode_chunked(input, 1024);
        assert_eq!(clean, STRIPPED_ESCAPE, "{label}");
        assert_eq!(placements, vec![expected_placement.clone()], "{label}");
        assert_eq!(images.len(), 1, "{label}");
        assert_eq!(images[0].1.mime_type, "image/png", "{label}");
        assert_eq!(images[0].1.data, png, "{label}");
        assert!(scans <= 3, "{label}: {scans} full scans over ~47 chunks");
    }

    // Bare ST cut right between ESC and `\`.
    let bytes = bare_st.as_bytes();
    let mut parser = ImageParser::new();
    let first = parser.process(&bytes[..bytes.len() - 1]);
    assert!(first.clean_bytes.is_empty() && first.new_images.is_empty());
    let second = parser.process(&bytes[bytes.len() - 1..]);
    assert_eq!(second.clean_bytes, STRIPPED_ESCAPE);
    assert_eq!(second.new_images.len(), 1);
    assert_eq!(second.new_images[0].1.data, png);
}

/// Chunked bare and passthrough-wrapped escapes append interior chunks in
/// linear time without rescanning `pending` on every `%output` line.
#[test]
fn a_large_chunked_escape_does_not_rescan_quadratically() {
    use base64::Engine;
    let png = png_of_size(256 * 1024);
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png);
    let bare = format!("\x1b]1337;File=inline=1;width=10;height=5:{b64}\x07");
    let wrapped = format!("\x1bPtmux;{}\x1b\\", bare.replace('\x1b', "\x1b\x1b"));

    for (label, input) in [("bare", bare.as_bytes()), ("wrapped", wrapped.as_bytes())] {
        let mut parser = ImageParser::new();
        let mut images = Vec::new();
        let chunks = input.chunks(64).count();
        assert!(chunks > 5_000);
        for chunk in input.chunks(64) {
            images.extend(parser.process(chunk).new_images);
        }
        assert_eq!(images.len(), 1, "{label}");
        assert_eq!(images[0].1.data, png, "{label}");
        assert!(
            parser.full_scans <= 3,
            "{label}: {} full scans across {chunks} chunks (expected O(1) scans)",
            parser.full_scans
        );
    }
}
