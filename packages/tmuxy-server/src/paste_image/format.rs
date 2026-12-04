//! The image types a paste may carry, each told by its signature and sized
//! from its header alone: the pixels are never decoded.

const MAX_PIXELS: u64 = 40_000_000;

#[derive(Clone, Copy)]
pub(super) enum ImageFormat {
    Png,
    Jpeg,
    Webp,
    Gif,
}

impl ImageFormat {
    pub(super) fn from_content_type(content_type: &str) -> Option<Self> {
        match content_type {
            "image/png" => Some(Self::Png),
            "image/jpeg" => Some(Self::Jpeg),
            "image/webp" => Some(Self::Webp),
            "image/gif" => Some(Self::Gif),
            _ => None,
        }
    }

    /// The file name's ending, dot included.
    pub(super) fn suffix(self) -> &'static str {
        match self {
            Self::Png => ".png",
            Self::Jpeg => ".jpg",
            Self::Webp => ".webp",
            Self::Gif => ".gif",
        }
    }

    /// Whether `body` starts as this format does and says it holds between
    /// one pixel and the limit.
    pub(super) fn accepts(self, body: &[u8]) -> bool {
        let size = match self {
            Self::Png => png_size(body),
            Self::Jpeg => jpeg_size(body),
            Self::Webp => webp_size(body),
            Self::Gif => gif_size(body),
        };
        size.is_some_and(|(width, height)| {
            width > 0 && height > 0 && u64::from(width) * u64::from(height) <= MAX_PIXELS
        })
    }
}

fn bytes<const N: usize>(body: &[u8], at: usize) -> Option<[u8; N]> {
    body.get(at..)?.first_chunk().copied()
}

fn be16(body: &[u8], at: usize) -> Option<u16> {
    bytes(body, at).map(u16::from_be_bytes)
}

fn le16(body: &[u8], at: usize) -> Option<u16> {
    bytes(body, at).map(u16::from_le_bytes)
}

fn le24(body: &[u8], at: usize) -> Option<u32> {
    bytes(body, at).map(|[a, b, c]| u32::from_le_bytes([a, b, c, 0]))
}

/// The `IHDR` chunk, which comes first and whole.
fn png_size(body: &[u8]) -> Option<(u32, u32)> {
    let header = body.get(..33)?;
    if !header.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR") {
        return None;
    }
    let width = u32::from_be_bytes(bytes(header, 16)?);
    let height = u32::from_be_bytes(bytes(header, 20)?);
    Some((width, height))
}

/// The logical screen descriptor.
fn gif_size(body: &[u8]) -> Option<(u32, u32)> {
    let header = body.get(..13)?;
    if !header.starts_with(b"GIF87a") && !header.starts_with(b"GIF89a") {
        return None;
    }
    Some((le16(header, 6)?.into(), le16(header, 8)?.into()))
}

/// The first chunk of the RIFF container: a lossy frame (`VP8 `), a lossless
/// one (`VP8L`) or the extended format's canvas (`VP8X`).
fn webp_size(body: &[u8]) -> Option<(u32, u32)> {
    if !body.starts_with(b"RIFF") || body.get(8..12)? != b"WEBP" {
        return None;
    }
    match body.get(12..16)? {
        // A key frame's tag and start code, then 14 bits of each dimension.
        b"VP8 " => {
            if body.get(20)? & 1 != 0 || body.get(23..26)? != b"\x9d\x01\x2a" {
                return None;
            }
            let side = |at| le16(body, at).map(|v| u32::from(v & 0x3fff));
            Some((side(26)?, side(28)?))
        }
        // A signature byte, then each dimension less one in 14 bits.
        b"VP8L" => {
            if *body.get(20)? != 0x2f {
                return None;
            }
            let packed = u32::from_le_bytes(bytes(body, 21)?);
            Some(((packed & 0x3fff) + 1, ((packed >> 14) & 0x3fff) + 1))
        }
        // Flags and reserved bytes, then each dimension less one in 24 bits.
        b"VP8X" => Some((le24(body, 24)? + 1, le24(body, 27)? + 1)),
        _ => None,
    }
}

/// The first start-of-frame segment, found by stepping over the segments
/// before it by their lengths (an Exif thumbnail is inside one of those).
fn jpeg_size(body: &[u8]) -> Option<(u32, u32)> {
    if !body.starts_with(b"\xff\xd8") {
        return None;
    }
    let mut at = 2;
    loop {
        if *body.get(at)? != 0xff {
            return None;
        }
        // A marker may be preceded by any number of fill bytes.
        while *body.get(at)? == 0xff {
            at += 1;
        }
        let marker = *body.get(at)?;
        at += 1;
        match marker {
            // Markers that stand alone, with no length.
            0x01 | 0xd0..=0xd7 => continue,
            // Stuffing, a second image, the end, or pixel data before a frame.
            0x00 | 0xd8..=0xda => return None,
            _ => {}
        }
        let length = usize::from(be16(body, at)?);
        if length < 2 {
            return None;
        }
        // C4, C8 and CC share the range but are not frames.
        if matches!(marker, 0xc0..=0xcf) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
            // Length, sample precision, height, width.
            if length < 7 {
                return None;
            }
            let height = be16(body, at + 3)?;
            let width = be16(body, at + 5)?;
            return Some((width.into(), height.into()));
        }
        at += length;
    }
}
