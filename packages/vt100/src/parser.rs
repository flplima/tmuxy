/// A parser for terminal output which produces an in-memory representation of
/// the terminal contents.
pub struct Parser<CB: crate::callbacks::Callbacks = ()> {
    parser: vte::Parser,
    screen: crate::perform::WrappedScreen<CB>,
    /// The incomplete UTF-8 character the last write ended with, held for
    /// the next (see [`Parser::process`]).
    held: Vec<u8>,
    /// How far into an OSC the stream is, so one cannot grow vte's buffer
    /// without end (see [`MAX_OSC_BYTES`]).
    osc: OscLength,
}

/// The longest OSC string read. vte keeps an OSC's bytes in a buffer that,
/// built with `std`, has no cap, so an `ESC ]` followed by output that never
/// ends it grew that buffer for as long as the output ran. Past this many
/// bytes the OSC is discarded up to its terminator and never dispatched, as
/// tmux discards one past its input buffer. Above the largest OSC anything
/// reads: an OSC 52 clipboard write that tmuxy honours is at most 2 MiB.
pub const MAX_OSC_BYTES: usize = 4 * 1024 * 1024;

/// Where the stream stands with respect to an OSC string, read the way vte
/// reads it: `ESC ]` opens one, and BEL, CAN, SUB or ESC ends it.
#[derive(Clone, Copy, Debug, Default)]
struct OscLength {
    /// The last byte was an ESC, so a `]` now opens an OSC.
    after_esc: bool,
    /// Bytes of the open OSC so far, if one is open.
    open: Option<usize>,
    /// The open OSC ran past [`MAX_OSC_BYTES`]: what is left of it is
    /// dropped.
    discarding: bool,
}

impl Parser {
    /// Creates a new terminal parser of the given size and with the given
    /// amount of scrollback.
    #[must_use]
    pub fn new(rows: u16, cols: u16, scrollback_len: usize) -> Self {
        Self {
            parser: vte::Parser::new(),
            held: Vec::new(),
            osc: OscLength::default(),
            screen: crate::perform::WrappedScreen::new(
                rows,
                cols,
                scrollback_len,
            ),
        }
    }
}

impl<CB: crate::callbacks::Callbacks> Parser<CB> {
    /// Creates a new terminal parser of the given size and with the given
    /// amount of scrollback. Terminal events will be reported via method
    /// calls on the provided [`Callbacks`](crate::callbacks::Callbacks)
    /// implementation.
    pub fn new_with_callbacks(
        rows: u16,
        cols: u16,
        scrollback_len: usize,
        callbacks: CB,
    ) -> Self {
        Self {
            parser: vte::Parser::new(),
            held: Vec::new(),
            osc: OscLength::default(),
            screen: crate::perform::WrappedScreen::new_with_callbacks(
                rows,
                cols,
                scrollback_len,
                callbacks,
            ),
        }
    }

    /// Processes the contents of the given byte string, and updates the
    /// in-memory terminal state.
    ///
    /// A character split across writes is held back whole: vte decodes one
    /// on a separate path that, with an invalid byte soon after, dropped
    /// the valid characters in between (vte 0.15 `advance_partial_utf8`), so
    /// the screen depended on where the writes happened to end.
    pub fn process(&mut self, bytes: &[u8]) {
        let joined;
        let bytes = if self.held.is_empty() {
            bytes
        } else {
            joined = [std::mem::take(&mut self.held).as_slice(), bytes].concat();
            joined.as_slice()
        };
        let whole = bytes.len() - incomplete_utf8_tail(bytes);
        self.advance(&bytes[..whole]);
        self.held = bytes[whole..].to_vec();
    }

    /// Feed `bytes` to vte, less the part of an OSC past [`MAX_OSC_BYTES`].
    /// At the cap vte is started afresh, which drops the OSC it held
    /// without dispatching it; the rest of the OSC is skipped. Its BEL goes
    /// too, while a CAN, SUB or ESC that ends it reaches vte, which reads
    /// them in the ground state as it would have at the end of the OSC.
    fn advance(&mut self, bytes: &[u8]) {
        let mut from = 0;
        for (i, &byte) in bytes.iter().enumerate() {
            let ends_osc = matches!(byte, 0x07 | 0x18 | 0x1A | 0x1B);
            if self.osc.discarding {
                if ends_osc {
                    self.osc = OscLength {
                        after_esc: byte == 0x1B,
                        ..OscLength::default()
                    };
                    from = if byte == 0x07 { i + 1 } else { i };
                } else {
                    from = i + 1;
                }
                continue;
            }
            match self.osc.open {
                Some(_) if ends_osc => {
                    self.osc.open = None;
                    self.osc.after_esc = byte == 0x1B;
                }
                Some(len) if len >= MAX_OSC_BYTES => {
                    self.parser.advance(&mut self.screen, &bytes[from..i]);
                    self.parser = vte::Parser::new();
                    self.osc = OscLength {
                        discarding: true,
                        ..OscLength::default()
                    };
                    from = i + 1;
                }
                Some(len) => self.osc.open = Some(len + 1),
                None => {
                    if self.osc.after_esc && byte == b']' {
                        self.osc.open = Some(0);
                    }
                    self.osc.after_esc = byte == 0x1B;
                }
            }
        }
        if from < bytes.len() {
            self.parser.advance(&mut self.screen, &bytes[from..]);
        }
    }

    /// Returns a reference to a [`Screen`](crate::Screen) object containing
    /// the terminal state.
    #[must_use]
    pub fn screen(&self) -> &crate::Screen {
        &self.screen.screen
    }

    /// Returns a mutable reference to a [`Screen`](crate::Screen) object
    /// containing the terminal state.
    #[must_use]
    pub fn screen_mut(&mut self) -> &mut crate::Screen {
        &mut self.screen.screen
    }

    /// Returns a reference to the [`Callbacks`](crate::callbacks::Callbacks)
    /// state object passed into the constructor.
    pub fn callbacks(&self) -> &CB {
        &self.screen.callbacks
    }

    /// Returns a mutable reference to the
    /// [`Callbacks`](crate::callbacks::Callbacks) state object passed into
    /// the constructor.
    pub fn callbacks_mut(&mut self) -> &mut CB {
        &mut self.screen.callbacks
    }
}

impl Default for Parser {
    /// Returns a parser with dimensions 80x24 and no scrollback.
    fn default() -> Self {
        Self::new(24, 80, 0)
    }
}

impl std::io::Write for Parser {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.process(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// How many bytes at the end of `bytes` start a UTF-8 character that is not
/// complete yet: a lead byte and fewer continuation bytes than it needs.
fn incomplete_utf8_tail(bytes: &[u8]) -> usize {
    for back in 1..=bytes.len().min(3) {
        let byte = bytes[bytes.len() - back];
        if byte & 0xC0 == 0x80 {
            continue;
        }
        let needs = match byte {
            0xC0..=0xDF => 2,
            0xE0..=0xEF => 3,
            0xF0..=0xFF => 4,
            _ => return 0,
        };
        return if back < needs { back } else { 0 };
    }
    0
}
