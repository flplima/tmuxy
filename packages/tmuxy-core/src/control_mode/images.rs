//! Terminal image protocol support.
//!
//! Three protocols are intercepted from raw terminal output before the bytes
//! reach the vt100 emulator:
//!
//! - **iTerm2 Inline Images** — `ESC ] 1337 ; File=<args> : <base64> BEL/ST`
//! - **Kitty Graphics Protocol** — `ESC _ G<keys>;<base64-payload> ESC \`
//!   (APC sequence, supports chunked transfer where the final chunk may omit `m=0`)
//! - **Sixel** — `ESC P <params> q <sixel data> ESC \` (DCS), decoded to PNG
//!   via the `icy_sixel` pure-Rust decoder.
//!
//! Each parsed payload is stored as a `StoredImage` (PNG/JPEG/GIF bytes plus
//! mime type). An `ImagePlacement` records where on the terminal grid the
//! image should render. The frontend pulls the bytes via the HTTP image
//! handler keyed by `(pane_id, image_id)`.
//!
//! tmux **control mode** forwards passthrough sequences verbatim through
//! `%output`, so the original bytes arrive here (docs/RICH-RENDERING.md).

mod decode_budget;
mod escape_string;
mod kitty;
mod kitty_placeholders;
mod sixel_and_iterm;
mod sixel_plan;
mod stream;

use decode_budget::DecodeBudget;
use escape_string::{find_osc_end, string_end, Ends};
use escape_string::{StringEnd, StringKind};
use kitty::rgba_to_png;
use serde::{Deserialize, Serialize};
pub(crate) use sixel_and_iterm::base64_decode;
use sixel_and_iterm::{detect_mime_type, overlaps};

// `std::time::Instant::now()` panics on wasm32; web-time backs it with
// performance.now() in the browser.
#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;
#[cfg(target_arch = "wasm32")]
use web_time::Instant;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ImageProtocol {
    ITerm2,
    Kitty,
    Sixel,
}

/// An image placement on the terminal grid.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImagePlacement {
    /// Unique image ID (auto-incremented within this parser).
    pub id: u32,
    /// Row where the image starts (0-indexed, screen-relative; negative when scrolled into history).
    pub row: i32,
    /// Column where the image starts (0-indexed).
    pub col: u16,
    /// Width in terminal cells.
    pub width_cells: u16,
    /// Height in terminal cells.
    pub height_cells: u16,
    pub protocol: ImageProtocol,
    /// Fill the cells exactly instead of fitting inside them: iTerm2's
    /// `preserveAspectRatio=0`. A picture whose cells ARE its coordinate
    /// space (a program that maps a clicked cell to a pixel of its picture)
    /// must not be letterboxed, or a click lands where the picture is not.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub stretch: bool,
}

#[derive(Debug, Clone)]
pub struct StoredImage {
    /// Raw image data (PNG, JPEG, GIF, etc.).
    pub data: Vec<u8>,
    /// MIME type (e.g., "image/png").
    pub mime_type: String,
}

/// In-flight kitty chunked transfer (across multiple APC sequences).
///
/// Kitty splits large payloads into chunks with `m=1` (more); the final chunk
/// may mark `m=0` or omit `m` entirely. Subsequent chunks may omit metadata
/// (other than `i=`/`m=`), so the first chunk's transmission keys are kept.
#[derive(Debug)]
struct KittyChunked {
    /// When the transfer was opened; see `MAX_CHUNKED_AGE`.
    opened_at: Instant,
    /// Accumulated base64 payload (still encoded).
    payload: String,
    /// Image format (`f=`) from the first chunk: 32 = RGBA, 24 = RGB, 100 = PNG.
    format: u32,
    /// Payload compression (`o=`); `z` is ZLIB.
    compression: Option<u8>,
    /// Source pixel width (`s=`).
    src_width: u32,
    /// Source pixel height (`v=`).
    src_height: u32,
    /// Display rows (`r=`) — 0 if unset.
    rows: u32,
    /// Display columns (`c=`) — 0 if unset.
    cols: u32,
    /// The transfer creates a virtual placement represented by Unicode cells.
    unicode_placeholder: bool,
}

/// Per-pane image parser state.
#[derive(Debug, Default)]
pub struct ImageParser {
    next_id: u32,
    /// Active image placements on the current screen.
    pub placements: Vec<ImagePlacement>,
    cursor_row: u16,
    cursor_col: u16,
    /// Kitty chunked transfers in progress, keyed by image id (`i=`).
    /// Single-chunk transfers (no `m=` key) bypass this map.
    kitty_chunks: std::collections::HashMap<u32, KittyChunked>,
    /// The order transfers were opened in, so the cap evicts the oldest.
    kitty_chunk_order: std::collections::VecDeque<u32>,
    /// Kitty protocol image ids mapped to the ids used by the HTTP image store.
    kitty_image_ids: std::collections::HashMap<u32, u32>,
    /// The order kitty ids were seen in, so `MAX_KITTY_IMAGE_IDS` evicts the oldest.
    kitty_image_order: std::collections::VecDeque<u32>,
    /// Internal image ids whose screen placement comes from Unicode cells.
    kitty_virtual_images: std::collections::HashSet<u32>,
    /// How many times the screen was walked for placeholder cells. The walk
    /// is the one per-output cost that scales with the grid, so a test holds
    /// it to the chunks that can change a placement.
    #[cfg(test)]
    pub(crate) placeholder_scans: usize,
    /// Full buffer scans in `process_with` (past `extend_unterminated`), so a
    /// test holds multi-chunk escapes to linear work.
    #[cfg(test)]
    pub(crate) full_scans: usize,
    /// A tmux passthrough wrapper split across `%output` chunks, as it came:
    /// unwrapped once the rest arrives.
    pending: Vec<u8>,
    /// An image escape (iTerm2/kitty/sixel) split across `%output` chunks,
    /// already unwrapped, carried into the next `process()` call so a large
    /// payload isn't torn (its header rendered as garbage text and the image
    /// dropped). Kept apart from `pending` so it is never unwrapped twice: an
    /// unwrapped payload can itself look like a wrapper. In the stream it
    /// comes before whatever `pending` holds.
    held: Vec<u8>,
    /// The buffer holds one unterminated escape (in `held` and/or `pending`),
    /// so a chunk bringing no terminator is appended without rescanning: over
    /// an 8 MiB image in 4 KiB chunks, rescanning is gigabytes.
    pending_unterminated: bool,
    /// The main screen's pictures, set aside while an application runs on the
    /// alternate screen (`Some` exactly while it does), and put back when it
    /// leaves — the way a terminal keeps the two screens apart.
    main_screen_placements: Option<Vec<ImagePlacement>>,
    /// The last few bytes passed to the terminal, in earlier chunks too: a
    /// cursor home there makes the erase-below that follows clear the screen.
    clean_tail: Vec<u8>,
    /// What this pane's pictures may still be decoded into.
    decode_budget: DecodeBudget,
    /// When the output being processed was read.
    now: Option<Instant>,
}

/// What vt100 reads where an image escape was taken out of the stream: a
/// bare ST. The escape's own ESC ended any sequence the terminal was in (an
/// ESC, a CSI's parameters), and the string it opened ended at its
/// terminator; with nothing in its place, the bytes after it would finish
/// that earlier sequence, so the same output read differently depending on
/// where tmux cut it into `%output` lines.
const STRIPPED_ESCAPE: &[u8] = b"\x1b\\";

/// Upper bound on a buffered incomplete image escape; past it the stream is
/// taken as malformed and no longer buffered.
const MAX_PENDING_IMAGE: usize = 8 * 1024 * 1024;

/// Upper bound on ONE chunked Kitty transfer, assembled across many
/// well-formed escapes (`MAX_PENDING_IMAGE` bounds only the unparsed tail).
const MAX_CHUNKED_IMAGE: usize = MAX_PENDING_IMAGE;

/// Upper bound on what a passed-through picture file (iTerm2, Kitty
/// `f=100`) declares, in its header, it decodes to.
const MAX_DECODED_IMAGE_BYTES: usize = 64 * 1024 * 1024;

/// How many kitty image ids a pane remembers for placeholder lookup: the
/// same bound as the pane's image store, since an id whose bytes are gone
/// has nothing left to place.
const MAX_KITTY_IMAGE_IDS: usize = 256;

/// How many chunked transfers may be in flight at once.
///
/// Each `m=1` with a fresh id opens an entry that lives until its `m=0`
/// arrives, which a program is under no obligation to send. Past this the
/// oldest is dropped: that costs a hostile stream its earliest transfer and a
/// legitimate one nothing (a terminal sends one at a time).
const MAX_INFLIGHT_CHUNKED: usize = 16;

/// How long an unfinished chunked transfer is kept.
///
/// The in-flight cap bounds how MANY transfers a pane can leave open, not for
/// how long. A real transfer streams its chunks back to back, so one quiet
/// this long is abandoned, and dropped the next time any chunk arrives.
const MAX_CHUNKED_AGE: std::time::Duration = std::time::Duration::from_secs(30);

impl ImageParser {
    fn expire_stale_chunked(&mut self, now: Instant) {
        if self.kitty_chunks.is_empty() {
            return;
        }
        self.kitty_chunks
            .retain(|_, entry| now.duration_since(entry.opened_at) < MAX_CHUNKED_AGE);
        let live = &self.kitty_chunks;
        self.kitty_chunk_order.retain(|id| live.contains_key(id));
    }
}

pub struct ImageProcessResult {
    /// Bytes with image sequences stripped (for vt100).
    pub clean_bytes: Vec<u8>,
    /// Newly completed images to store.
    pub new_images: Vec<(u32, StoredImage)>,
}

impl ImageParser {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&mut self) {
        self.placements.clear();
        self.main_screen_placements = None;
        self.kitty_chunks.clear();
        self.kitty_chunk_order.clear();
        self.kitty_image_ids.clear();
        self.kitty_image_order.clear();
        self.kitty_virtual_images.clear();
        self.cursor_row = 0;
        self.cursor_col = 0;
        self.pending.clear();
        self.held.clear();
        self.pending_unterminated = false;
    }

    /// Record a placement, replacing any already anchored at the same cell.
    ///
    /// A live preview repaints in place: it homes the cursor and sends the next
    /// frame at the same spot. The protocol's own `a=d` empties the pane
    /// first, which over control mode leaves the frame visibly missing until
    /// the next one arrives; swapping the picture at that anchor keeps exactly
    /// one frame on screen.
    ///
    /// Not only the same anchor: a picture drawn OVER another covers it, so a
    /// program that re-centres its picture after a resize leaves no copy.
    fn place(&mut self, placement: ImagePlacement) {
        self.placements.retain(|p| !overlaps(p, &placement));
        self.placements.push(placement);
    }

    /// Shift all active placements up by `delta` rows as the terminal scrolls,
    /// evicting only placements whose bottom edge has scrolled past the
    /// scrollback buffer (`-(max_scrollback as i32)`).
    pub fn shift_rows_up(&mut self, delta: u32, max_scrollback: usize) {
        if delta == 0 {
            return;
        }
        let d = delta as i32;
        let limit = -(max_scrollback as i32);
        for p in &mut self.placements {
            p.row = p.row.saturating_sub(d);
        }
        self.placements
            .retain(|p| p.row.saturating_add(i32::from(p.height_cells)) > limit);
    }

    /// Shift all active placements down by `delta` rows on reverse scroll.
    pub fn shift_rows_down(&mut self, delta: u32) {
        if delta == 0 {
            return;
        }
        let d = delta as i32;
        for p in &mut self.placements {
            p.row = p.row.saturating_add(d);
        }
    }

    /// Reset for a capture-pane refill: clear in-flight transfer state but
    /// PRESERVE placements. capture-pane output never contains the original
    /// image escapes (tmux strips them from history), so a capture cannot
    /// bring an image back.
    pub fn reset_for_capture(&mut self) {
        self.kitty_chunks.clear();
        self.kitty_chunk_order.clear();
        self.cursor_row = 0;
        self.cursor_col = 0;
    }

    /// Reset for a pane resize: on the alternate screen, retire placements
    /// (the full-screen application will redraw on `SIGWINCH`), while on the
    /// primary screen preserve placements (CLI tools like `kitten icat`,
    /// `chafa`, `imgcat` have already exited and will not redraw on zoom or
    /// resize). Always keep in-flight transfers intact so a resize mid-frame
    /// does not spill the remaining base64 as text.
    pub fn reset_for_resize(&mut self, in_alt_screen: bool) {
        if in_alt_screen || self.main_screen_placements.is_some() {
            self.placements.clear();
        }
    }

    pub fn update_cursor(&mut self, row: u16, col: u16) {
        self.cursor_row = row;
        self.cursor_col = col;
    }

    pub fn process(&mut self, content: &[u8]) -> ImageProcessResult {
        let mut clean_bytes = Vec::with_capacity(content.len());
        let new_images = self.process_with(content, Instant::now(), |chunk, _| {
            clean_bytes.extend_from_slice(chunk);
        });
        ImageProcessResult {
            clean_bytes,
            new_images,
        }
    }

    /// Process raw output bytes, flushing clean (non-image) byte spans through
    /// `on_clean_bytes` before each image placement or screen switch so the
    /// caller can advance its terminal emulator and update `(cursor_row,
    /// cursor_col)` and scroll offsets at the exact point in the byte stream
    /// where each image escape appears. `now` is the decode budget's clock.
    pub fn process_with<F>(
        &mut self,
        content: &[u8],
        now: Instant,
        on_clean_bytes: F,
    ) -> Vec<(u32, StoredImage)>
    where
        F: FnMut(&[u8], &mut Self),
    {
        self.now = Some(now);
        let mut on_terminal = on_clean_bytes;
        let mut on_clean_bytes = |bytes: &[u8], parser: &mut Self| {
            parser.note_clean(bytes);
            on_terminal(bytes, parser);
        };
        // Append chunks that cannot end a buffered incomplete escape without
        // rescanning what was already held.
        if self.extend_unterminated(content) {
            return Vec::new();
        }
        self.pending_unterminated = false;
        #[cfg(test)]
        {
            self.full_scans += 1;
        }
        let buffered;
        let content: &[u8] = if self.pending.is_empty() {
            content
        } else {
            self.pending.extend_from_slice(content);
            buffered = std::mem::take(&mut self.pending);
            &buffered
        };

        // Payloads tmux was asked to relay verbatim are unwrapped first, so
        // everything below sees the escapes the application actually wrote.
        let unwrapped;
        let (content, payload_end): (&[u8], usize) = match self.unwrap_passthrough(content) {
            Some((bytes, end)) => {
                unwrapped = bytes;
                (&unwrapped, end)
            }
            None => (content, 0),
        };
        // What was held back last time, already unwrapped, goes first. From
        // `raw_from` on, the bytes came through as they were sent.
        let raw_from = self.held.len() + payload_end;
        let joined;
        let content: &[u8] = if self.held.is_empty() {
            content
        } else {
            joined = [std::mem::take(&mut self.held).as_slice(), content].concat();
            &joined
        };

        // A cut-off wrapper in `pending` comes next, and its ESC ends what
        // the chunk leaves open, as it does when it arrives on its own.
        let ends = Ends::of_then(content, !self.pending.is_empty());

        let mut output = Vec::with_capacity(content.len());
        let mut new_images = Vec::new();
        let mut i = 0;

        while i < content.len() {
            // An ESC that ends the chunk may start a picture (or tmux's
            // wrapper around one) in the next: held, so the escape is read
            // whole whatever byte the line ended on. Not when a cut-off
            // wrapper waits in `pending`: its ESC comes next.
            if i + 1 == content.len() && content[i] == 0x1B && self.pending.is_empty() {
                self.hold(&content[i..], raw_from.saturating_sub(i));
                break;
            }
            if i + 1 < content.len() && content[i] == 0x1B {
                let nxt = content[i + 1];

                // A screen clear or a screen switch takes the pictures on that
                // screen with it. Only watched, never consumed: vt100 still has
                // to clear its own grid.
                // Held for its final byte unless a cut-off wrapper waits in
                // `pending`: its ESC aborts the CSI.
                if nxt == b'['
                    && !self.observe_csi(&content[i..], &mut output, &mut on_clean_bytes)
                    && self.pending.is_empty()
                {
                    self.hold_csi(&content[i..], raw_from.saturating_sub(i));
                    break;
                } else if nxt == b'c' {
                    // RIS: a full reset leaves nothing behind on either screen.
                    self.placements.clear();
                    self.main_screen_placements = None;
                }

                // Before a picture, the text up to it is flushed so it lands
                // at the cursor that text leaves.
                let flush_first = !output.is_empty()
                    && match nxt {
                        // iTerm2: ESC ] 1337 ; File= ...
                        b']' => {
                            content[i..].starts_with(b"\x1b]1337;")
                                && find_osc_end(&content[i + 2..]).is_some()
                        }
                        // Kitty Graphics Protocol: ESC _ G ... ESC \
                        b'_' => {
                            content[i..].starts_with(b"\x1b_G")
                                && ends.after(i + 2, StringKind::Apc)
                        }
                        // Sixel: ESC P ... q ... ESC \
                        b'P' => ends.after(i + 2, StringKind::Dcs),
                        _ => false,
                    };
                if flush_first {
                    let flushed = std::mem::take(&mut output);
                    on_clean_bytes(&flushed, self);
                }
                let parsed = match nxt {
                    b']' => self.try_parse_iterm2(&content[i..]),
                    b'_' => self.try_parse_kitty(&content[i..]),
                    b'P' => self.try_parse_sixel(&content[i..]),
                    _ => None,
                };
                if let Some((consumed, image)) = parsed {
                    output.extend_from_slice(STRIPPED_ESCAPE);
                    if nxt == b'P' {
                        output.extend(self.line_below(&image));
                    }
                    new_images.extend(image);
                    i += consumed;
                    continue;
                }

                // An image-capable escape with no terminator in the rest of
                // the chunk is split across `%output` lines: buffered, so its
                // torn header never reaches vt100.
                if matches!(nxt, b']' | b'_' | b'P') && !ends.after(i + 2, StringKind::of(nxt)) {
                    let tail = &content[i..];
                    if tail.len() <= MAX_PENDING_IMAGE {
                        self.hold(tail, raw_from.saturating_sub(i));
                        break;
                    }
                }
            }

            output.push(content[i]);
            i += 1;
        }

        if !output.is_empty() {
            on_clean_bytes(&output, self);
        }

        new_images
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_budget;
#[cfg(test)]
mod tests_header;
#[cfg(test)]
mod tests_placeholders;
#[cfg(test)]
mod tests_sixel;
#[cfg(test)]
mod tests_split;
