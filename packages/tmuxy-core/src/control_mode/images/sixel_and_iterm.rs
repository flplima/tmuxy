use super::decode_budget::MAX_CANVAS_BYTES;
use super::sixel_plan::sixel_plan;
use super::*;
use base64::Engine;

/// The most a Sixel payload's canvas may copy growing, when it cannot be
/// sized up front (`SixelPlan::size_at`).
pub(super) const MAX_SIXEL_GROWTH_BYTES: usize = 4 * MAX_CANVAS_BYTES;

/// What opens tmux's DCS passthrough wrapper.
const PASSTHROUGH: &[u8] = b"\x1bPtmux;";

impl ImageParser {
    pub(super) fn try_parse_iterm2(
        &mut self,
        data: &[u8],
    ) -> Option<(usize, Option<(u32, StoredImage)>)> {
        let prefix = b"\x1b]1337;";
        if data.len() < prefix.len() || &data[..prefix.len()] != prefix {
            return None;
        }

        let (end, content) = find_osc_end(&data[2..])?;
        let end = end + 2;
        let content_str = String::from_utf8_lossy(content);

        if !content_str.starts_with("1337;File=") {
            return Some((end, None));
        }
        let file_part = &content_str["1337;File=".len()..];
        let colon_pos = file_part.find(':')?;
        let args_str = &file_part[..colon_pos];
        let base64_data = &file_part[colon_pos + 1..];

        let mut width_cells: u16 = 0;
        let mut height_cells: u16 = 0;
        let mut inline = false;
        let mut stretch = false;
        for arg in args_str.split(';') {
            if let Some(val) = arg.strip_prefix("width=") {
                width_cells = parse_iterm2_dim(val, 8);
            } else if let Some(val) = arg.strip_prefix("height=") {
                height_cells = parse_iterm2_dim(val, 16);
            } else if arg == "inline=1" {
                inline = true;
            } else if arg == "preserveAspectRatio=0" {
                stretch = true;
            }
        }
        if !inline || base64_data.len() > MAX_CHUNKED_IMAGE {
            return Some((end, None));
        }

        let decoded = base64_decode(base64_data).unwrap_or_default();
        if decoded.is_empty() {
            return Some((end, None));
        }
        let Some(mime_type) = detect_mime_type(&decoded) else {
            return Some((end, None));
        };

        if width_cells == 0 {
            width_cells = 40;
        }
        if height_cells == 0 {
            height_cells = 20;
        }

        let id = self.next_id;
        self.next_id += 1;
        self.place(ImagePlacement {
            id,
            row: i32::from(self.cursor_row),
            col: self.cursor_col,
            width_cells,
            height_cells,
            protocol: ImageProtocol::ITerm2,
            stretch,
        });
        Some((
            end,
            Some((
                id,
                StoredImage {
                    data: decoded,
                    mime_type: mime_type.to_string(),
                },
            )),
        ))
    }

    // Sixel (DCS Pq...ST) is re-encoded as PNG, so every protocol reaches the
    // frontend as an <img src> served by /api/images.

    pub(super) fn try_parse_sixel(
        &mut self,
        data: &[u8],
    ) -> Option<(usize, Option<(u32, StoredImage)>)> {
        if data.len() < 4 || data[0] != 0x1B || data[1] != b'P' {
            return None;
        }
        let (end, consumed) = match string_end(data, 2, StringKind::Dcs)? {
            StringEnd::Terminated { at, after } => (at, after),
            StringEnd::Aborted => return None,
        };
        let body = &data[2..end];

        // Sixel data starts after the `q` introducer, and all that may come
        // before it is the introducer's numeric parameters (`P1;P2;P3`). Other
        // DCS strings can hold a `q` too without being pictures: nvim asks the
        // terminal about its capabilities with XTGETTCAP (`ESC P + q <hex>`)
        // when it starts, and DECRQSS is `ESC P $ q`. Decoded as Sixel, those
        // left a few black pixels wherever the cursor happened to be.
        let q_pos = match body.iter().position(|&b| b == b'q') {
            Some(p) if body[..p].iter().all(|&b| b.is_ascii_digit() || b == b';') => p,
            _ => return Some((consumed, None)),
        };
        let sixel_payload = &body[q_pos + 1..];

        // The decoder allocates the whole canvas, sized by what the payload
        // declares or draws; a 30-byte raster attribute can ask for gigabytes.
        // The canvas is decoded and encoded here, on the pane's monitor, so
        // it spends the pane's decode budget too: one escape declaring a
        // full canvas is bounded, and so is a file made of them.
        let plan = sixel_plan(sixel_payload);
        let (max_width, max_height) = plan.extent();
        let canvas = max_width.saturating_mul(max_height).saturating_mul(4);
        let growth = match plan.size_at {
            Some(_) => 0,
            None => plan.growth_bytes,
        };
        if canvas > MAX_CANVAS_BYTES
            || growth > MAX_SIXEL_GROWTH_BYTES
            || !self.take_decode(canvas.saturating_add(growth))
        {
            return Some((consumed, None));
        }

        // Without raster attributes icy_sixel grows its canvas a column or
        // a band at a time, copying it whole each time. Put before the first
        // growth, they size it once, when that leaves the picture as it was;
        // otherwise a payload whose growing would copy too much is not drawn.
        let sized = match plan.size_at {
            Some(at) => [
                &sixel_payload[..at],
                format!("\"1;1;{max_width};{max_height}").as_bytes(),
                &sixel_payload[at..],
            ]
            .concat(),
            None => sixel_payload.to_vec(),
        };
        let sixel_payload = &sized[..];

        // icy_sixel's full-DCS decoder expects the whole envelope, ESC P to
        // ESC \.
        let full = [&data[..q_pos + 3], sixel_payload, &data[end..consumed]].concat();
        let img = match icy_sixel::SixelImage::decode(&full) {
            Ok(img) => img,
            Err(_) => {
                // Fall back to payload-only decode in case the wrapper rejects
                // some non-standard parameter strings.
                let settings = icy_sixel::decoder::DcsSettings::new(None, None, None);
                match icy_sixel::SixelImage::decode_from_dcs(sixel_payload, settings) {
                    Ok(img) => img,
                    Err(_) => return Some((consumed, None)),
                }
            }
        };

        let png = match rgba_to_png(&img.pixels, 32, img.width as u32, img.height as u32) {
            Some(b) => b,
            None => return Some((consumed, None)),
        };

        // Approximate grid placement from pixel dims; cells are ~8x16.
        let width_cells = (img.width as u32 / 8).clamp(1, 200) as u16;
        let height_cells = (img.height as u32 / 16).clamp(1, 100) as u16;

        let id = self.next_id;
        self.next_id += 1;
        self.place(ImagePlacement {
            id,
            row: i32::from(self.cursor_row),
            col: self.cursor_col,
            width_cells,
            height_cells,
            protocol: ImageProtocol::Sixel,
            stretch: false,
        });

        Some((
            consumed,
            Some((
                id,
                StoredImage {
                    data: png,
                    mime_type: "image/png".to_string(),
                },
            )),
        ))
    }

    /// What moves vt100's cursor past a Sixel picture just placed: to the
    /// start of the line below it, where tmux built with Sixel and xterm
    /// leave theirs, so the text after the picture is printed under it and
    /// not hidden behind it. vt100 never sees the picture, so the move is
    /// spelled out, a line feed per row: at the bottom of the screen those
    /// scroll it, and the picture with it, as a terminal makes room for one.
    pub(super) fn line_below(&self, image: &Option<(u32, StoredImage)>) -> Vec<u8> {
        let rows = image
            .as_ref()
            .and_then(|(id, _)| self.placements.iter().find(|p| p.id == *id))
            .map_or(0, |p| usize::from(p.height_cells));
        if rows == 0 {
            return Vec::new();
        }
        let mut bytes = vec![b'\r'];
        bytes.extend(std::iter::repeat_n(b'\n', rows));
        bytes
    }

    /// Undo tmux's DCS passthrough — `ESC P tmux; <payload, every ESC doubled>
    /// ESC \` — so the payload is parsed as if the application had written it
    /// to the terminal itself. Returns `None` when there is nothing wrapped.
    ///
    /// An application inside tmux is meant to wrap any escape tmux does not
    /// understand; that is how the image protocols reach a terminal sitting
    /// behind tmux. tmuxy is not behind tmux — it reads the pane stream — so
    /// the wrapper arrives here intact and has to be undone. Reading it also
    /// keeps the pane's title intact: tmux takes a bare APC string for a title
    /// (its `input_exit_apc`), so a Kitty frame sent unwrapped turns the pane
    /// title into base64 while it draws.
    ///
    /// Also says where in the result the last unwrapped payload ends: every
    /// byte from there on was copied through as it came, and could still
    /// start a wrapper the next chunk completes.
    ///
    /// A chunk that ends partway into the wrapper's own prefix (`ESC P`,
    /// `ESC Ptm`) holds that tail too: passed on, its ESC aborted an escape
    /// held from before that the whole wrapper would have ended.
    pub(super) fn unwrap_passthrough(&mut self, content: &[u8]) -> Option<(Vec<u8>, usize)> {
        let cut = (2..PASSTHROUGH.len())
            .rev()
            .find(|&n| content.ends_with(&PASSTHROUGH[..n]));
        let Some(n) = cut else {
            return self.unwrap_whole(content);
        };
        let (before, tail) = content.split_at(content.len() - n);
        let unwrapped = self
            .unwrap_whole(before)
            .unwrap_or_else(|| (before.to_vec(), 0));
        self.pending.extend_from_slice(tail);
        self.pending_unterminated = false;
        Some(unwrapped)
    }

    fn unwrap_whole(&mut self, content: &[u8]) -> Option<(Vec<u8>, usize)> {
        if !content.windows(PASSTHROUGH.len()).any(|w| w == PASSTHROUGH) {
            return None;
        }
        let mut out = Vec::with_capacity(content.len());
        let mut payload_end = 0;
        let mut i = 0;
        while i < content.len() {
            if content[i..].starts_with(PASSTHROUGH) {
                match undouble_escapes(&content[i + PASSTHROUGH.len()..]) {
                    Some((payload, consumed)) => {
                        out.extend_from_slice(&payload);
                        payload_end = out.len();
                        i += PASSTHROUGH.len() + consumed;
                    }
                    None => {
                        // Truncated at the chunk boundary: hold the tail so the
                        // next call sees the whole wrapper.
                        let tail = &content[i..];
                        if tail.len() <= MAX_PENDING_IMAGE {
                            self.pending.extend_from_slice(tail);
                            self.pending_unterminated = true;
                        } else {
                            out.extend_from_slice(tail);
                            payload_end = out.len();
                        }
                        return Some((out, payload_end));
                    }
                }
            } else {
                out.push(content[i]);
                i += 1;
            }
        }
        Some((out, payload_end))
    }

    /// Retire pictures for the CSI sequences that empty a screen.
    ///
    /// A placement is anchored to cells, not drawn into them, so vt100
    /// clearing its grid does not touch it. `emitted` is the clean output of
    /// this chunk so far, to see whether an erase-below starts from the top
    /// left. `false` when the CSI runs to the end of `data` unfinished: its
    /// final byte is in the next chunk, and it is held for it.
    pub(super) fn observe_csi<F>(
        &mut self,
        data: &[u8],
        emitted: &mut Vec<u8>,
        on_flush: &mut F,
    ) -> bool
    where
        F: FnMut(&[u8], &mut Self),
    {
        let mut j = 2;
        let private = data.get(j) == Some(&b'?');
        if private {
            j += 1;
        }
        let start = j;
        while j < data.len() && (data[j].is_ascii_digit() || data[j] == b';') {
            j += 1;
        }
        let Some(&final_byte) = data.get(j) else {
            return j > MAX_HELD_CSI;
        };
        let params = &data[start..j];
        match (private, final_byte) {
            // ED 2 erases the whole screen; ED 0 (the default) erases from the
            // cursor down, which is the whole screen right after a home — the
            // `ESC [ H ESC [ J` pair curses applications clear with.
            (false, b'J') => {
                let erase_below = params.is_empty() || params == b"0";
                if params == b"2"
                    || (erase_below && ends_with_cursor_home(&self.recent_clean(emitted)))
                {
                    self.placements.clear();
                }
            }
            (true, b'h') if names_alternate_screen(params) => {
                if !emitted.is_empty() {
                    let flushed = std::mem::take(emitted);
                    on_flush(&flushed, self);
                }
                match self.main_screen_placements {
                    None => {
                        self.main_screen_placements = Some(std::mem::take(&mut self.placements))
                    }
                    // Entering again clears the alternate screen.
                    Some(_) => self.placements.clear(),
                }
            }
            (true, b'l') if names_alternate_screen(params) => {
                if !emitted.is_empty() {
                    let flushed = std::mem::take(emitted);
                    on_flush(&flushed, self);
                }
                if let Some(main) = self.main_screen_placements.take() {
                    self.placements = main;
                }
            }
            _ => {}
        }
        true
    }
}

/// The longest unfinished CSI held for the next chunk: one longer is no
/// screen switch or clear, and goes on.
const MAX_HELD_CSI: usize = 64;

/// Whether two placements share a cell.
pub(super) fn overlaps(a: &ImagePlacement, b: &ImagePlacement) -> bool {
    let span_u16 = |start: u16, len: u16| (start, start.saturating_add(len.max(1)));
    let span_i32 = |start: i32, len: u16| (start, start.saturating_add(i32::from(len.max(1))));
    let (a_left, a_right) = span_u16(a.col, a.width_cells);
    let (b_left, b_right) = span_u16(b.col, b.width_cells);
    let (a_top, a_bottom) = span_i32(a.row, a.height_cells);
    let (b_top, b_bottom) = span_i32(b.row, b.height_cells);
    a_left < b_right && b_left < a_right && a_top < b_bottom && b_top < a_bottom
}

/// Whether the bytes end with a cursor move to the top left (CUP to 1;1).
pub(super) fn ends_with_cursor_home(bytes: &[u8]) -> bool {
    [
        &b"\x1b[H"[..],
        b"\x1b[1;1H",
        b"\x1b[;H",
        b"\x1b[1H",
        b"\x1b[f",
        b"\x1b[1;1f",
    ]
    .iter()
    .any(|home| bytes.ends_with(home))
}

/// Whether DECSET/DECRST parameters name an alternate-screen mode.
pub(super) fn names_alternate_screen(params: &[u8]) -> bool {
    params
        .split(|&b| b == b';')
        .any(|p| p == b"1049" || p == b"1047" || p == b"47")
}

fn parse_iterm2_dim(raw: &str, px_per_cell: u16) -> u16 {
    // iTerm2 dimensions can be cells (`10`), pixels (`100px`), or percent
    // (`50%`). Percent without a viewport is ambiguous; clamp it to a
    // reasonable default.
    if let Some(px) = raw.strip_suffix("px") {
        return px
            .parse::<u16>()
            .map(|n| (n / px_per_cell).max(1))
            .unwrap_or(0);
    }
    if let Some(pct) = raw.strip_suffix('%') {
        return pct
            .parse::<u16>()
            .map(|n| ((n as u32 * 80 / 100) as u16).max(1))
            .unwrap_or(0);
    }
    raw.parse::<u16>().unwrap_or(0)
}

/// Read a tmux passthrough body up to its terminating `ESC \`, restoring every
/// doubled `ESC` on the way. Returns the payload and how many bytes it spanned,
/// or `None` when the terminator has not arrived yet.
pub(super) fn undouble_escapes(body: &[u8]) -> Option<(Vec<u8>, usize)> {
    let mut payload = Vec::with_capacity(body.len());
    let mut i = 0;
    while i < body.len() {
        if body[i] == 0x1B {
            match body.get(i + 1) {
                None => return None,
                Some(0x1B) => {
                    payload.push(0x1B);
                    i += 2;
                }
                Some(b'\\') => return Some((payload, i + 2)),
                Some(_) => {
                    payload.push(body[i]);
                    i += 1;
                }
            }
        } else {
            payload.push(body[i]);
            i += 1;
        }
    }
    None
}

/// Decode standard base64 (and url-safe), padded or not, tolerating embedded
/// whitespace. `None` for anything that is not base64 in any of those forms.
pub(crate) fn base64_decode(input: &str) -> Option<Vec<u8>> {
    use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD};
    // Strip whitespace that real-world payloads often inject for readability.
    let cleaned: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    [STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD]
        .iter()
        .find_map(|engine| engine.decode(&cleaned).ok())
}

/// Detect a supported raster image from its header and reject payloads whose
/// declared dimensions would decode past `MAX_DECODED_IMAGE_BYTES`.
pub(super) fn detect_mime_type(data: &[u8]) -> Option<&'static str> {
    let (format, width, height) = crate::image_header::inspect(data)?;
    let decoded_bytes = u64::from(width)
        .checked_mul(u64::from(height))?
        .checked_mul(4)?;
    (decoded_bytes <= MAX_DECODED_IMAGE_BYTES as u64).then_some(format.mime())
}
