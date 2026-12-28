//! What a pane's pictures may cost: the canvas one picture is decoded into,
//! the file a compressed one inflates to, and the decoded bytes a pane may
//! spend over time. The clock is the caller's (`process_with`).

use super::decode_budget::{DecodeBudget, DECODE_BURST_BYTES, DECODE_BYTES_PER_SECOND};
use super::*;
use base64::Engine;
use std::io::Write;
use std::time::Duration;

/// A 1x1 PNG's signature and header.
const PNG_1X1_HEADER: &[u8] =
    b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR\0\0\0\x01\0\0\0\x01\x08\0\0\0\0\x3a\x7e\x9b\x55";

fn zlib(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    encoder.write_all(bytes).expect("in memory");
    encoder.finish().expect("in memory")
}

/// A Kitty `f=100,o=z` escape whose file is a PNG header padded to `len`.
fn kitty_png_inflating_to(len: usize, id: u32) -> Vec<u8> {
    let mut file = PNG_1X1_HEADER.to_vec();
    file.resize(len, 0);
    let b64 = base64::engine::general_purpose::STANDARD.encode(zlib(&file));
    format!("\x1b_Ga=T,f=100,o=z,i={id};{b64}\x1b\\").into_bytes()
}

/// A Sixel escape declaring a `width` x `height` canvas, one pixel drawn.
fn sixel(width: usize, height: usize) -> Vec<u8> {
    format!("\x1bPq\"1;1;{width};{height}#0;2;100;0;0#0~\x1b\\").into_bytes()
}

fn images_at(parser: &mut ImageParser, bytes: &[u8], now: Instant) -> usize {
    parser.process_with(bytes, now, |_, _| {}).len()
}

#[test]
fn a_compressed_file_inflating_past_what_an_uncompressed_one_could_be_is_dropped() {
    // About 16 KB of output inflating to 16 MiB of "PNG": the header reads
    // as a 1x1 picture, so only the inflated size can refuse it.
    let now = Instant::now();
    let mut parser = ImageParser::new();
    let bomb = kitty_png_inflating_to(2 * MAX_CHUNKED_IMAGE, 1);
    assert!(bomb.len() < 64 * 1024);
    assert_eq!(images_at(&mut parser, &bomb, now), 0);
    assert!(parser.placements.is_empty());

    let file = kitty_png_inflating_to(64 * 1024, 2);
    assert_eq!(images_at(&mut parser, &file, now), 1);
}

#[test]
fn a_compressed_picture_dropped_while_inflating_spends_the_budget_too() {
    let now = Instant::now();
    let mut parser = ImageParser::new();
    let bomb = kitty_png_inflating_to(2 * MAX_CHUNKED_IMAGE, 1);
    assert_eq!(images_at(&mut parser, &bomb, now), 0);
    assert_eq!(
        parser.decode_budget.available(now),
        DECODE_BURST_BYTES - MAX_CHUNKED_IMAGE
    );
}

#[test]
fn a_sixel_canvas_past_a_screens_worth_is_dropped() {
    let now = Instant::now();
    let mut parser = ImageParser::new();
    assert_eq!(images_at(&mut parser, &sixel(3000, 3000), now), 0);
    assert_eq!(images_at(&mut parser, &sixel(640, 480), now), 1);
}

#[test]
fn an_image_viewer_redrawing_a_few_pictures_at_once_draws_them_all() {
    let now = Instant::now();
    let mut parser = ImageParser::new();
    let frame = sixel(640, 480);
    let drawn: usize = (0..10).map(|_| images_at(&mut parser, &frame, now)).sum();
    assert_eq!(drawn, 10);
}

#[test]
fn a_pane_past_its_decode_budget_draws_again_once_it_has_earned_it_back() {
    let now = Instant::now();
    let mut parser = ImageParser::new();
    // A stream of full-canvas escapes has spent all but one small picture.
    let small = 100 * 100 * 4;
    assert!(parser
        .decode_budget
        .take(DECODE_BURST_BYTES - small * 3 / 2, now));
    assert_eq!(images_at(&mut parser, &sixel(100, 100), now), 1);
    // Nothing left to spend: the escape is still taken out of the stream,
    // never drawn as text.
    let mut text = Vec::new();
    let images = parser.process_with(&sixel(100, 100), now, |clean, _| {
        text.extend_from_slice(clean)
    });
    assert!(images.is_empty());
    assert_eq!(text, STRIPPED_ESCAPE);

    let later = now + Duration::from_millis(100);
    assert_eq!(images_at(&mut parser, &sixel(100, 100), later), 1);

    // Raw RGBA and inflating spend the same budget.
    let left = parser.decode_budget.available(later);
    assert!(parser.decode_budget.take(left, later));
    let pixels = base64::engine::general_purpose::STANDARD.encode(vec![255u8; 4 * 16 * 16]);
    let rgba = format!("\x1b_Ga=T,f=32,s=16,v=16,i=7;{pixels}\x1b\\");
    assert_eq!(images_at(&mut parser, rgba.as_bytes(), later), 0);
    assert_eq!(
        images_at(&mut parser, &kitty_png_inflating_to(4096, 8), later),
        0
    );
    let after = later + Duration::from_secs(1);
    assert_eq!(images_at(&mut parser, rgba.as_bytes(), after), 1);
    assert_eq!(
        images_at(&mut parser, &kitty_png_inflating_to(4096, 8), after),
        1
    );
}

#[test]
fn the_budget_is_earned_back_at_its_rate_up_to_its_burst() {
    let now = Instant::now();
    let mut budget = DecodeBudget::default();
    assert_eq!(budget.available(now), DECODE_BURST_BYTES);
    assert!(budget.take(DECODE_BURST_BYTES, now));
    assert!(!budget.take(1, now));
    let half = now + Duration::from_millis(500);
    assert_eq!(budget.available(half), DECODE_BYTES_PER_SECOND / 2);
    let much_later = now + Duration::from_secs(3600);
    assert_eq!(budget.available(much_later), DECODE_BURST_BYTES);
    // A clock read out of order earns nothing and takes nothing away.
    assert_eq!(budget.available(now), DECODE_BURST_BYTES);
}
