use super::*;
use base64::Engine;

/// Minimal 1x1 grey PNG; bytes 16..24 hold width and height in big-endian.
const PNG_1X1: &[u8] = b"\x89PNG\r\n\x1a\n\
    \0\0\0\x0dIHDR\0\0\0\x01\0\0\0\x01\x08\0\0\0\0\x3a\x7e\x9b\x55\
    \0\0\0\x0aIDAT\x78\x9c\x63\x60\0\0\0\x02\0\x01\x48\xaf\xa4\x71\
    \0\0\0\0IEND\xae\x42\x60\x82";

fn png_sized(width: u32, height: u32) -> Vec<u8> {
    let mut png = PNG_1X1.to_vec();
    png[16..20].copy_from_slice(&width.to_be_bytes());
    png[20..24].copy_from_slice(&height.to_be_bytes());
    png
}

fn jpeg_sized(width: u16, height: u16) -> Vec<u8> {
    // APP0, DHT (shares 0xc0..=0xcf range, not a frame), fill byte, SOF0.
    let mut jpeg = b"\xff\xd8\xff\xe0\0\x04ab\xff\xc4\0\x02\xff\xff\xc0\0\x0b\x08".to_vec();
    jpeg.extend(height.to_be_bytes());
    jpeg.extend(width.to_be_bytes());
    jpeg.extend(b"\x01\x01\x11\0\xff\xd9");
    jpeg
}

fn gif_sized(version: &[u8; 6], width: u16, height: u16) -> Vec<u8> {
    let mut gif = version.to_vec();
    gif.extend(width.to_le_bytes());
    gif.extend(height.to_le_bytes());
    gif.extend(b"\0\0\0;");
    gif
}

fn webp_wrap(chunk: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut webp = b"RIFF".to_vec();
    webp.extend((data.len() as u32 + 12).to_le_bytes());
    webp.extend(b"WEBP");
    webp.extend(chunk);
    webp.extend((data.len() as u32).to_le_bytes());
    webp.extend(data);
    webp
}

fn webp_vp8(width: u16, height: u16) -> Vec<u8> {
    let mut data = b"\x10\0\0\x9d\x01\x2a".to_vec();
    data.extend(width.to_le_bytes());
    data.extend(height.to_le_bytes());
    webp_wrap(b"VP8 ", &data)
}

fn webp_vp8l(width: u32, height: u32) -> Vec<u8> {
    let mut data = vec![0x2f];
    data.extend(((width - 1) | ((height - 1) << 14)).to_le_bytes());
    webp_wrap(b"VP8L", &data)
}

fn webp_vp8x(width: u32, height: u32) -> Vec<u8> {
    let mut data = vec![0; 4];
    data.extend(&(width - 1).to_le_bytes()[..3]);
    data.extend(&(height - 1).to_le_bytes()[..3]);
    webp_wrap(b"VP8X", &data)
}

fn feed_iterm2(bytes: &[u8]) -> Vec<(u32, StoredImage)> {
    let mut parser = ImageParser::new();
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    let seq = format!("\x1b]1337;File=inline=1;width=4;height=2:{b64}\x07");
    parser.process(seq.as_bytes()).new_images
}

fn feed_kitty_f100(bytes: &[u8]) -> Vec<(u32, StoredImage)> {
    let mut parser = ImageParser::new();
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    let seq = format!("\x1b_Ga=T,f=100,c=4,r=2;{b64}\x1b\\");
    parser.process(seq.as_bytes()).new_images
}

#[test]
fn iterm2_and_kitty_reject_decompression_bombs_by_header_dimensions() {
    let bombs: [(&str, Vec<u8>); 9] = [
        ("png 65535x65535", png_sized(65535, 65535)),
        ("png u32::MAX", png_sized(u32::MAX, u32::MAX)),
        ("png just over 64 MiB cap", png_sized(4096, 4097)),
        ("jpeg 65535x65535", jpeg_sized(65535, 65535)),
        ("jpeg just over cap", jpeg_sized(4096, 4097)),
        ("gif 65535x65535", gif_sized(b"GIF89a", 65535, 65535)),
        ("webp vp8 just over cap", webp_vp8(4096, 4097)),
        ("webp vp8l just over cap", webp_vp8l(4096, 4097)),
        ("webp vp8x 100000x100000", webp_vp8x(100_000, 100_000)),
    ];

    for (label, bytes) in bombs {
        assert!(
            feed_iterm2(&bytes).is_empty(),
            "iTerm2 accepted bomb: {label}"
        );
        assert!(
            feed_kitty_f100(&bytes).is_empty(),
            "Kitty f=100 accepted bomb: {label}"
        );
    }
}

#[test]
fn iterm2_and_kitty_reject_zero_dimension_and_truncated_headers() {
    let bad: [(&str, Vec<u8>); 12] = [
        ("png 0x1", png_sized(0, 1)),
        ("png 1x0", png_sized(1, 0)),
        ("png magic only", b"\x89PNG\r\n\x1a\n".to_vec()),
        ("jpeg 0x1", jpeg_sized(0, 1)),
        ("jpeg magic only", b"\xff\xd8\xff\xe0".to_vec()),
        ("jpeg sos before sof", b"\xff\xd8\xff\xda\0\x02".to_vec()),
        ("jpeg bad segment len", b"\xff\xd8\xff\xe0\0\x01".to_vec()),
        ("gif 0x1", gif_sized(b"GIF89a", 0, 1)),
        ("gif magic only", b"GIF89a".to_vec()),
        ("webp vp8 0x1", webp_vp8(0, 1)),
        ("webp magic only", b"RIFF....WEBP".to_vec()),
        ("webp unknown chunk", webp_wrap(b"XXXX", &[0; 16])),
    ];

    for (label, bytes) in bad {
        assert!(
            feed_iterm2(&bytes).is_empty(),
            "iTerm2 accepted invalid header: {label}"
        );
        assert!(
            feed_kitty_f100(&bytes).is_empty(),
            "Kitty f=100 accepted invalid header: {label}"
        );
    }
}

#[test]
fn iterm2_and_kitty_accept_valid_bounded_images_of_every_format() {
    let valid: [(&str, &str, Vec<u8>); 12] = [
        ("png 1x1", "image/png", png_sized(1, 1)),
        ("png at cap", "image/png", png_sized(4096, 4096)),
        ("jpeg 1x1", "image/jpeg", jpeg_sized(1, 1)),
        ("jpeg at cap", "image/jpeg", jpeg_sized(4096, 4096)),
        ("gif87a 1x1", "image/gif", gif_sized(b"GIF87a", 1, 1)),
        (
            "gif89a at cap",
            "image/gif",
            gif_sized(b"GIF89a", 4096, 4096),
        ),
        ("webp vp8 1x1", "image/webp", webp_vp8(1, 1)),
        ("webp vp8 at cap", "image/webp", webp_vp8(4096, 4096)),
        ("webp vp8l 1x1", "image/webp", webp_vp8l(1, 1)),
        ("webp vp8l at cap", "image/webp", webp_vp8l(4096, 4096)),
        ("webp vp8x 1x1", "image/webp", webp_vp8x(1, 1)),
        ("webp vp8x at cap", "image/webp", webp_vp8x(4096, 4096)),
    ];

    for (label, expected_mime, bytes) in valid {
        let iterm = feed_iterm2(&bytes);
        assert_eq!(iterm.len(), 1, "iTerm2 rejected valid image: {label}");
        assert_eq!(iterm[0].1.mime_type, expected_mime, "{label}");

        let kitty = feed_kitty_f100(&bytes);
        assert_eq!(kitty.len(), 1, "Kitty f=100 rejected valid image: {label}");
        assert_eq!(kitty[0].1.mime_type, expected_mime, "{label}");
    }
}
