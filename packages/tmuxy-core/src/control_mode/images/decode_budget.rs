//! How many bytes of pixels a pane's pictures may be decoded into, over time.
//!
//! One escape's decode is bounded by the canvas cap; this bounds how many of
//! them a pane may have decoded in a row. A Sixel escape of some 25 bytes can
//! declare a full canvas, and a file made of them would otherwise keep the
//! pane's monitor decoding and encoding pictures for hours.

use super::{ImageParser, Instant};

/// The largest canvas a Sixel picture or a raw RGB/RGBA Kitty picture is
/// decoded into: a 4K screen's worth (3840x2160 at 4 bytes a pixel fits),
/// more than any pane can show.
pub(super) const MAX_CANVAS_BYTES: usize = 32 * 1024 * 1024;

/// How many decoded bytes a pane may spend at once: four full canvases, so a
/// program drawing a few large pictures in one go (an image viewer's grid of
/// thumbnails, a redraw after a resize) draws them all.
pub(super) const DECODE_BURST_BYTES: usize = 4 * MAX_CANVAS_BYTES;

/// How many decoded bytes a second a pane earns back: one full canvas, or a
/// 640x360 picture thirty-six times over.
pub(super) const DECODE_BYTES_PER_SECOND: usize = MAX_CANVAS_BYTES;

/// A pane's decode allowance: a token bucket of bytes, full to begin with.
#[derive(Debug)]
pub(super) struct DecodeBudget {
    available: usize,
    /// When `available` was last brought up to date.
    at: Option<Instant>,
}

impl Default for DecodeBudget {
    fn default() -> Self {
        Self {
            available: DECODE_BURST_BYTES,
            at: None,
        }
    }
}

impl DecodeBudget {
    /// What may be decoded at `now`.
    pub(super) fn available(&mut self, now: Instant) -> usize {
        if let Some(at) = self.at {
            let earned =
                now.saturating_duration_since(at).as_secs_f64() * DECODE_BYTES_PER_SECOND as f64;
            // `as` saturates a float past usize::MAX.
            self.available = self
                .available
                .saturating_add(earned as usize)
                .min(DECODE_BURST_BYTES);
        }
        // Never back: a clock read out of order must not earn the same
        // interval twice.
        self.at = Some(self.at.map_or(now, |at| at.max(now)));
        self.available
    }

    /// Spend `bytes` at `now` if there are that many to spend.
    pub(super) fn take(&mut self, bytes: usize, now: Instant) -> bool {
        if bytes > self.available(now) {
            return false;
        }
        self.available -= bytes;
        true
    }
}

impl ImageParser {
    /// When the output being processed was read.
    pub(super) fn now(&self) -> Instant {
        self.now.unwrap_or_else(Instant::now)
    }

    /// Whether `bytes` of pixels may be decoded now, spending them if so.
    pub(super) fn take_decode(&mut self, bytes: usize) -> bool {
        let now = self.now();
        self.decode_budget.take(bytes, now)
    }
}
