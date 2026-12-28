//! What a pane's pictures may cost: the file a compressed one inflates to.

use super::*;
use base64::Engine;
use std::io::Write;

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

fn images_at(parser: &mut ImageParser, bytes: &[u8]) -> usize {
    parser.process(bytes).new_images.len()
}

#[test]
fn a_compressed_file_inflating_past_what_an_uncompressed_one_could_be_is_dropped() {
    // About 16 KB of output inflating to 16 MiB of "PNG": the header reads
    // as a 1x1 picture, so only the inflated size can refuse it.
    let mut parser = ImageParser::new();
    let bomb = kitty_png_inflating_to(2 * MAX_CHUNKED_IMAGE, 1);
    assert!(bomb.len() < 64 * 1024);
    assert_eq!(images_at(&mut parser, &bomb), 0);
    assert!(parser.placements.is_empty());

    let file = kitty_png_inflating_to(64 * 1024, 2);
    assert_eq!(images_at(&mut parser, &file), 1);
}
