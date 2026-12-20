//! What the image parser carries from one chunk of a pane's output to the
//! next, so the same output reads the same wherever tmux cut its `%output`
//! lines (A11 in docs/INVARIANTS.md).

use super::escape_string::ends_pending_escape;
use super::{ImageParser, MAX_PENDING_IMAGE};

/// How many bytes of the terminal's stream `clean_tail` keeps: the longest
/// cursor home `ends_with_cursor_home` knows.
const CLEAN_TAIL: usize = 8;

impl ImageParser {
    /// When the parser holds a single unterminated escape (unwrapped in
    /// `held`, bare in `pending`, or an incomplete passthrough wrapper in
    /// `pending`) and `content` cannot end it or push it past
    /// `MAX_PENDING_IMAGE`, append `content` without rescanning the buffer.
    /// A chunk that cannot end it holds no escape byte at all, so it cannot
    /// start a passthrough wrapper either.
    pub(super) fn extend_unterminated(&mut self, content: &[u8]) -> bool {
        if !self.pending_unterminated
            || self.held.len() + self.pending.len() + content.len() > MAX_PENDING_IMAGE
            || content.last() == Some(&0x1B)
        {
            return false;
        }
        let tail = if self.pending.is_empty() {
            &self.held
        } else {
            &self.pending
        };
        if ends_pending_escape(tail, content) {
            return false;
        }
        if self.pending.is_empty() {
            self.held.extend_from_slice(content);
        } else {
            self.pending.extend_from_slice(content);
        }
        true
    }

    /// Keep `tail` for the next chunk: its first `unwrapped` bytes came out of
    /// a passthrough wrapper and are never unwrapped again; the rest came as
    /// sent and could still start one, so they wait with the raw bytes, ahead
    /// of any cut-off wrapper already there (in the stream they came first).
    pub(super) fn hold(&mut self, tail: &[u8], unwrapped: usize) {
        let had_wrapper = !self.pending.is_empty();
        let (unwrapped, raw) = tail.split_at(unwrapped.min(tail.len()));
        self.held.extend_from_slice(unwrapped);
        self.pending.splice(0..0, raw.iter().copied());
        self.pending_unterminated = !had_wrapper;
    }

    /// Keep an unfinished CSI for the next chunk, whose final byte may
    /// switch or clear a screen (`observe_csi`): passed on now, the switch
    /// went unseen and the screen's pictures stayed. The next chunk always
    /// rescans it, since a CSI ends at none of an escape string's ends.
    pub(super) fn hold_csi(&mut self, tail: &[u8], unwrapped: usize) {
        self.hold(tail, unwrapped);
        self.pending_unterminated = false;
    }

    /// Note `bytes` passed on to the terminal.
    pub(super) fn note_clean(&mut self, bytes: &[u8]) {
        self.clean_tail.extend_from_slice(bytes);
        let excess = self.clean_tail.len().saturating_sub(CLEAN_TAIL);
        self.clean_tail.drain(..excess);
    }

    /// What reached the terminal last, `emitted` (not yet passed on) included.
    pub(super) fn recent_clean(&self, emitted: &[u8]) -> Vec<u8> {
        [&self.clean_tail[..], emitted].concat()
    }
}
