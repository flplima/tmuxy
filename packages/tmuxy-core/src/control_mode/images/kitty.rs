use super::decode_budget::MAX_CANVAS_BYTES;
use super::*;
use std::io::Read;

// Kitty Graphics Protocol: ESC _ G<comma-separated keys>;<base64-payload> ESC \
//
// Keys honoured:
//   a   action (T=transmit+display, t=transmit only, p=display, d=delete)
//   f   format (24=RGB, 32=RGBA, 100=PNG); default 32 per spec
//   o   optional compression (`z` = ZLIB)
//   t   transmission medium (d=direct base64; only direct supported here)
//   i   image id (used to coalesce chunked transfers)
//   m   more-chunks flag (1=more, 0=last); absent = single-chunk
//   U   1 = the placement is drawn by Unicode placeholder cells
//   s,v source image pixel width/height (required for RGB/RGBA)
//   r,c display rows/cols on the terminal grid
//
// Other keys (X, Y, w, h, q, …) are ignored: the full image renders at the
// cursor, uncropped.

impl ImageParser {
    pub(super) fn try_parse_kitty(
        &mut self,
        data: &[u8],
    ) -> Option<(usize, Option<(u32, StoredImage)>)> {
        if data.len() < 4 || data[0] != 0x1B || data[1] != b'_' || data[2] != b'G' {
            return None;
        }

        // Incomplete (`None`): wait for more bytes. Aborted: not a picture.
        let (end, consumed) = match string_end(data, 3, StringKind::Apc)? {
            StringEnd::Terminated { at, after } => (at, after),
            StringEnd::Aborted => return None,
        };
        let body = &data[3..end];

        let (keys_part, payload_part) = match body.iter().position(|&b| b == b';') {
            Some(idx) => (&body[..idx], &body[idx + 1..]),
            None => (body, &[][..]),
        };
        let keys_str = String::from_utf8_lossy(keys_part);

        let mut action = b'T';
        let mut format: u32 = 32;
        let mut compression = None;
        let mut transmission = b'd';
        let mut image_id: Option<u32> = None;
        let mut more_chunks: Option<bool> = None;
        let mut src_w: u32 = 0;
        let mut src_h: u32 = 0;
        let mut rows: u32 = 0;
        let mut cols: u32 = 0;
        let mut delete_what: u8 = b'a';
        let mut unicode_placeholder = false;

        for kv in keys_str.split(',') {
            let mut it = kv.splitn(2, '=');
            let k = it.next().unwrap_or("");
            let v = it.next().unwrap_or("");
            match k {
                "a" => action = v.bytes().next().unwrap_or(b'T'),
                "f" => format = v.parse().unwrap_or(32),
                "o" => compression = v.bytes().next(),
                "t" => transmission = v.bytes().next().unwrap_or(b'd'),
                "i" => image_id = v.parse().ok(),
                "m" => more_chunks = Some(v == "1"),
                "s" => src_w = v.parse().unwrap_or(0),
                "v" => src_h = v.parse().unwrap_or(0),
                "r" => rows = v.parse().unwrap_or(0),
                "c" => cols = v.parse().unwrap_or(0),
                "d" => delete_what = v.bytes().next().unwrap_or(b'a'),
                "U" => unicode_placeholder = v == "1",
                _ => {}
            }
        }

        // a=d deletes placements: a live preview (ranger, zellij, a screenshot
        // loop) clears before each new frame. `d` says WHICH to drop; its
        // default 'a' (and 'A', which also frees the data) means all of them.
        // The narrower selectors are left alone rather than guessed at:
        // dropping the wrong picture is worse than keeping it.
        if action == b'd' {
            if delete_what == b'a' || delete_what == b'A' {
                self.placements.clear();
            }
            return Some((consumed, None));
        }

        // Only direct (base64-inline) transmission: file / shm transmission
        // would need filesystem access pane output must not be granted.
        if transmission != b'd' {
            return Some((consumed, None));
        }
        if action != b'T' && action != b'p' {
            return Some((consumed, None));
        }

        let payload_str = std::str::from_utf8(payload_part).ok()?;

        // Kitty only requires `i=` on the first chunk. Later chunks can carry
        // just `m=` (and `q=`), including the final chunk, so associate an
        // id-less packet with the sole transfer in flight. The protocol does
        // not interleave transfers; if malformed input leaves several open,
        // consuming an ambiguous continuation is safer than corrupting one.
        let image_id = match image_id {
            Some(id) => id,
            None if self.kitty_chunks.len() == 1 => *self.kitty_chunks.keys().next()?,
            None if self.kitty_chunks.is_empty() => 0,
            None => return Some((consumed, None)),
        };

        // Chunked transfer: accumulate while m=1, then finish on m=0 or on a
        // metadata-light final packet that omits `m`. Kitty 0.48 emits `m=1`
        // on the first chunk and omits `m=0` from the final one, so a packet
        // without `m` that matches an in-flight image id ends that transfer;
        // otherwise it is a standalone image as usual.
        let is_chunked = more_chunks.is_some() || self.kitty_chunks.contains_key(&image_id);
        let entry = if is_chunked {
            // The payload comes from pane output, so the number of open
            // transfers, the size of each and how long one may stay open are
            // all bounded.
            self.expire_stale_chunked(Instant::now());
            if !self.kitty_chunks.contains_key(&image_id)
                && self.kitty_chunks.len() >= MAX_INFLIGHT_CHUNKED
            {
                if let Some(oldest) = self.kitty_chunk_order.pop_front() {
                    self.kitty_chunks.remove(&oldest);
                }
            }
            if !self.kitty_chunks.contains_key(&image_id) {
                self.kitty_chunk_order.push_back(image_id);
            }
            let entry = self
                .kitty_chunks
                .entry(image_id)
                .or_insert_with(|| KittyChunked {
                    opened_at: Instant::now(),
                    payload: String::new(),
                    format,
                    compression,
                    src_width: src_w,
                    src_height: src_h,
                    rows,
                    cols,
                    unicode_placeholder,
                });
            if entry.payload.len().saturating_add(payload_str.len()) > MAX_CHUNKED_IMAGE {
                self.kitty_chunks.remove(&image_id);
                self.kitty_chunk_order.retain(|id| *id != image_id);
                return Some((consumed, None));
            }
            entry.payload.push_str(payload_str);
            if more_chunks == Some(true) {
                return Some((consumed, None));
            }
            self.kitty_chunk_order.retain(|id| *id != image_id);
            self.kitty_chunks.remove(&image_id)?
        } else {
            if payload_str.len() > MAX_CHUNKED_IMAGE {
                return Some((consumed, None));
            }
            KittyChunked {
                opened_at: Instant::now(),
                payload: payload_str.to_string(),
                format,
                compression,
                src_width: src_w,
                src_height: src_h,
                rows,
                cols,
                unicode_placeholder,
            }
        };

        let encoded = base64_decode(&entry.payload).unwrap_or_default();
        // A file is stored as it comes and the browser decodes it; raw pixels
        // are encoded here, on the pane's monitor, so they spend its budget.
        let limit = match entry.format {
            100 => MAX_PASSED_THROUGH_FILE,
            _ => MAX_CANVAS_BYTES,
        };
        let raw = match entry.compression {
            None if encoded.len() > limit => return Some((consumed, None)),
            None => encoded,
            // Inflating is work too, bounded by what the pane may still spend.
            Some(b'z') => {
                let now = self.now();
                let limit = limit.min(self.decode_budget.available(now));
                match zlib_decompress_bounded(&encoded, limit) {
                    Some(decoded) => decoded,
                    // Dropped, but inflated up to the limit all the same.
                    None => {
                        self.decode_budget.take(limit, now);
                        return Some((consumed, None));
                    }
                }
            }
            Some(_) => return Some((consumed, None)),
        };
        if raw.is_empty() {
            return Some((consumed, None));
        }
        let decoded = entry.compression.is_some() || entry.format != 100;
        if decoded && !self.take_decode(raw.len()) {
            return Some((consumed, None));
        }

        // Convert RGB/RGBA -> PNG so the frontend can render via <img>.
        let stored = match entry.format {
            100 => match detect_mime_type(&raw) {
                Some(mime) => StoredImage {
                    mime_type: mime.to_string(),
                    data: raw,
                },
                None => return Some((consumed, None)),
            },
            24 | 32 => match rgba_to_png(&raw, entry.format, entry.src_width, entry.src_height) {
                Some(png) => StoredImage {
                    data: png,
                    mime_type: "image/png".to_string(),
                },
                None => return Some((consumed, None)),
            },
            _ => return Some((consumed, None)),
        };

        let (width_cells, height_cells) = self.kitty_cell_dims(&entry);
        let id = self.next_id;
        self.next_id += 1;
        self.remember_kitty_id(image_id, id);
        if entry.unicode_placeholder {
            self.kitty_virtual_images.insert(id);
        } else {
            self.place(ImagePlacement {
                id,
                row: i32::from(self.cursor_row),
                col: self.cursor_col,
                width_cells,
                height_cells,
                protocol: ImageProtocol::Kitty,
                stretch: false,
            });
        }

        Some((consumed, Some((id, stored))))
    }

    fn kitty_cell_dims(&self, entry: &KittyChunked) -> (u16, u16) {
        // Caller-specified rows/cols win; otherwise approximate from pixel
        // dims using 8x16 cell heuristics so the placement isn't wildly off.
        let cols = if entry.cols > 0 {
            entry.cols as u16
        } else if entry.src_width > 0 {
            (entry.src_width / 8).clamp(1, 200) as u16
        } else {
            40
        };
        let rows = if entry.rows > 0 {
            entry.rows as u16
        } else if entry.src_height > 0 {
            (entry.src_height / 16).clamp(1, 100) as u16
        } else {
            20
        };
        (cols, rows)
    }
}

/// Upper bound on a passed-through Kitty `f=100` file once a ZLIB payload is
/// inflated: as large as an uncompressed one can come, so a small payload
/// cannot expand into a large buffer that is then stored as the picture.
const MAX_PASSED_THROUGH_FILE: usize = MAX_CHUNKED_IMAGE;

/// `compressed` inflated, or `None` past `limit` bytes.
fn zlib_decompress_bounded(compressed: &[u8], limit: usize) -> Option<Vec<u8>> {
    let decoder = flate2::read::ZlibDecoder::new(compressed);
    let mut decoded = Vec::new();
    decoder
        .take(limit as u64 + 1)
        .read_to_end(&mut decoded)
        .ok()?;
    (decoded.len() <= limit).then_some(decoded)
}

/// Encode raw RGB(format=24) or RGBA(format=32) pixel data as a PNG byte
/// buffer. Returns `None` if the dimensions don't match the payload length.
pub(super) fn rgba_to_png(pixels: &[u8], format: u32, width: u32, height: u32) -> Option<Vec<u8>> {
    if width == 0 || height == 0 {
        return None;
    }
    let (channels, color) = match format {
        24 => (3usize, png::ColorType::Rgb),
        32 => (4usize, png::ColorType::Rgba),
        _ => return None,
    };
    let expected = (width as usize)
        .checked_mul(height as usize)?
        .checked_mul(channels)?;
    if pixels.len() < expected {
        return None;
    }
    let mut out = Vec::with_capacity(pixels.len() / 2);
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(color);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&pixels[..expected]).ok()?;
    }
    Some(out)
}
