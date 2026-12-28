const BASE64: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
const CLIPBOARD_SELECTOR: &[u8] = b"cpqs01234567";
/// How many `;`-separated pieces of an OSC string vte keeps.
const MAX_OSC_PARAMS: usize = 16;

pub struct WrappedScreen<CB: crate::callbacks::Callbacks = ()> {
    pub screen: crate::screen::Screen,
    pub callbacks: CB,
    /// Last graphic character printed, for REP (`CSI Ps b`), which repeats it.
    pub last_char: Option<char>,
}

impl WrappedScreen<()> {
    pub fn new(rows: u16, cols: u16, scrollback_len: usize) -> Self {
        Self::new_with_callbacks(rows, cols, scrollback_len, ())
    }
}

impl<CB: crate::callbacks::Callbacks> WrappedScreen<CB> {
    pub fn new_with_callbacks(rows: u16, cols: u16, scrollback_len: usize, callbacks: CB) -> Self {
        Self {
            screen: crate::screen::Screen::new(crate::grid::Size { rows, cols }, scrollback_len),
            callbacks,
            last_char: None,
        }
    }
}

impl<CB: crate::callbacks::Callbacks> vte::Perform for WrappedScreen<CB> {
    fn print(&mut self, c: char) {
        if c == '\u{fffd}' || ('\u{80}'..'\u{a0}').contains(&c) {
            self.callbacks.unhandled_char(&mut self.screen, c);
        } else {
            self.screen.text(c);
            self.last_char = Some(c);
        }
    }

    fn execute(&mut self, b: u8) {
        self.last_char = None;
        match b {
            7 => self.callbacks.audible_bell(&mut self.screen),
            8 => self.screen.bs(),
            9 => self.screen.tab(),
            10 => self.screen.lf(),
            11 => self.screen.vt(),
            12 => self.screen.ff(),
            13 => self.screen.cr(),
            // we don't implement shift in/out alternate character sets, but
            // it shouldn't count as an "error"
            14 | 15 => {}
            _ => self.callbacks.unhandled_control(&mut self.screen, b),
        }
    }

    fn esc_dispatch(&mut self, intermediates: &[u8], _ignore: bool, b: u8) {
        self.last_char = None;
        match intermediates {
            [b'#'] => match b {
                b'3' => self
                    .screen
                    .dec_line_size(crate::row::LineSize::DoubleHeightTop),
                b'4' => self
                    .screen
                    .dec_line_size(crate::row::LineSize::DoubleHeightBottom),
                b'5' => {
                    self.screen.dec_line_size(crate::row::LineSize::Single);
                }
                b'6' => self.screen.dec_line_size(crate::row::LineSize::DoubleWidth),
                b'8' => self.screen.decaln(),
                _ => {
                    self.callbacks
                        .unhandled_escape(&mut self.screen, Some(b'#'), None, b);
                }
            },
            [i, ..] => {
                self.callbacks.unhandled_escape(
                    &mut self.screen,
                    Some(*i),
                    intermediates.get(1).copied(),
                    b,
                );
            }
            [] => match b {
                b'7' => self.screen.decsc(),
                b'8' => self.screen.decrc(),
                b'=' => self.screen.deckpam(),
                b'>' => self.screen.deckpnm(),
                b'M' => self.screen.ri(),
                b'c' => self.screen.ris(),
                b'g' => self.callbacks.visual_bell(&mut self.screen),
                _ => {
                    self.callbacks
                        .unhandled_escape(&mut self.screen, None, None, b);
                }
            },
        }
    }

    fn csi_dispatch(&mut self, params: &vte::Params, intermediates: &[u8], _ignore: bool, c: char) {
        let unhandled = |screen: &mut crate::screen::Screen| {
            self.callbacks.unhandled_csi(
                screen,
                intermediates.first().copied(),
                intermediates.get(1).copied(),
                &params.iter().collect::<Vec<_>>(),
                c,
            );
        };
        match intermediates.first() {
            None => match c {
                '@' => self.screen.ich(canonicalize_params_1(params, 1)),
                'A' => self.screen.cuu(canonicalize_params_1(params, 1)),
                'B' => self.screen.cud(canonicalize_params_1(params, 1)),
                'C' => self.screen.cuf(canonicalize_params_1(params, 1)),
                'D' => self.screen.cub(canonicalize_params_1(params, 1)),
                'E' => self.screen.cnl(canonicalize_params_1(params, 1)),
                'F' => self.screen.cpl(canonicalize_params_1(params, 1)),
                'G' => self.screen.cha(canonicalize_params_1(params, 1)),
                // HPA -- horizontal position absolute, identical to CHA.
                '`' => self.screen.cha(canonicalize_params_1(params, 1)),
                // HPR -- horizontal position relative, identical to CUF.
                'a' => self.screen.cuf(canonicalize_params_1(params, 1)),
                // CHT -- cursor forward tabulation. A row has a stop every
                // 8 columns, so a count past that many moves no further and
                // `CSI 65535 I` costs a row's stops, not 65,535 moves.
                'I' => {
                    for _ in 0..tab_count(params, self.screen.size().1) {
                        self.screen.tab();
                    }
                }
                // CBT -- cursor backward tabulation, bounded the same way.
                'Z' => {
                    for _ in 0..tab_count(params, self.screen.size().1) {
                        self.screen.back_tab();
                    }
                }
                // REP -- repeat the preceding graphic character, as tmux does
                // (input.c, INPUT_CSI_REP): at most to the end of the line, so
                // the mirror never wraps where tmux did not, and one 8-byte
                // sequence cannot amplify into 65,535 grid writes.
                'b' => {
                    if let Some(c) = self.last_char {
                        let (_, cols) = self.screen.size();
                        let (_, col) = self.screen.cursor_position();
                        let count = canonicalize_params_1(params, 1).min(cols.saturating_sub(col));
                        for _ in 0..count {
                            self.screen.text(c);
                        }
                    }
                }
                'H' => self.screen.cup(canonicalize_params_2(params, 1, 1)),
                // HVP -- horizontal and vertical position, identical to CUP.
                'f' => self.screen.cup(canonicalize_params_2(params, 1, 1)),
                'J' => self.screen.ed(canonicalize_params_1(params, 0), unhandled),
                'K' => self.screen.el(canonicalize_params_1(params, 0), unhandled),
                'L' => self.screen.il(canonicalize_params_1(params, 1)),
                'M' => self.screen.dl(canonicalize_params_1(params, 1)),
                'P' => self.screen.dch(canonicalize_params_1(params, 1)),
                'S' => self.screen.su(canonicalize_params_1(params, 1)),
                'T' => self.screen.sd(canonicalize_params_1(params, 1)),
                'X' => self.screen.ech(canonicalize_params_1(params, 1)),
                'd' => self.screen.vpa(canonicalize_params_1(params, 1)),
                'm' => self.screen.sgr(params, unhandled),
                'r' => self.screen.decstbm(canonicalize_params_decstbm(
                    params,
                    self.screen.grid().size(),
                )),
                't' => {
                    let mut params_iter = params.iter();
                    let op = params_iter.next().and_then(|x| x.first().copied());
                    if op == Some(8) {
                        let (screen_rows, screen_cols) = self.screen.size();
                        let rows = params_iter
                            .next()
                            .map_or(screen_rows, |x| *x.first().unwrap_or(&screen_rows));
                        let cols = params_iter
                            .next()
                            .map_or(screen_cols, |x| *x.first().unwrap_or(&screen_cols));
                        self.callbacks.resize(&mut self.screen, (rows, cols));
                    } else {
                        self.callbacks.unhandled_csi(
                            &mut self.screen,
                            None,
                            None,
                            &params.iter().collect::<Vec<_>>(),
                            c,
                        );
                    }
                }
                _ => {
                    self.callbacks.unhandled_csi(
                        &mut self.screen,
                        None,
                        None,
                        &params.iter().collect::<Vec<_>>(),
                        c,
                    );
                }
            },
            Some(b'?') => match c {
                'J' => self
                    .screen
                    .decsed(canonicalize_params_1(params, 0), unhandled),
                'K' => self
                    .screen
                    .decsel(canonicalize_params_1(params, 0), unhandled),
                'h' => self.screen.decset(params, unhandled),
                'l' => self.screen.decrst(params, unhandled),
                _ => {
                    self.callbacks.unhandled_csi(
                        &mut self.screen,
                        Some(b'?'),
                        intermediates.get(1).copied(),
                        &params.iter().collect::<Vec<_>>(),
                        c,
                    );
                }
            },
            // DECSCUSR -- set cursor style.
            Some(b' ') if c == 'q' => self
                .screen
                .set_cursor_shape(canonicalize_params_1(params, 0)),
            Some(i) => {
                self.callbacks.unhandled_csi(
                    &mut self.screen,
                    Some(*i),
                    intermediates.get(1).copied(),
                    &params.iter().collect::<Vec<_>>(),
                    c,
                );
            }
        }
        // Any CSI ends the run REP repeats, REP itself included (as in tmux).
        self.last_char = None;
    }

    fn osc_dispatch(&mut self, params: &[&[u8]], _bel_terminated: bool) {
        self.last_char = None;
        match params {
            // A title is everything after the first `;`: vte splits the
            // string at every one, and a shell titles a window with the
            // command line it runs, `;` and all.
            [b"0", title @ ..] if !title.is_empty() => {
                let title = title.join(&b';');
                self.callbacks.set_window_icon_name(&mut self.screen, &title);
                self.callbacks.set_window_title(&mut self.screen, &title);
            }
            [b"1", name @ ..] if !name.is_empty() => {
                let name = name.join(&b';');
                self.callbacks.set_window_icon_name(&mut self.screen, &name);
            }
            [b"2", title @ ..] if !title.is_empty() => {
                let title = title.join(&b';');
                self.callbacks.set_window_title(&mut self.screen, &title);
            }
            // OSC 8 ; params ; url. vte keeps no more than MAX_OSC_PARAMS
            // pieces and drops the rest, so a URL that filled them all may
            // have lost its tail: it opens no link rather than a wrong one.
            [b"8", _params, url @ ..] if !url.is_empty() => {
                if params.len() < MAX_OSC_PARAMS {
                    self.screen.osc8(&url.join(&b';'));
                } else {
                    self.screen.osc8(b"");
                }
            }
            // Kitty's text sizing: OSC 66 ; metadata ; text.
            [b"66", metadata, text @ ..] if !text.is_empty() => {
                let text = text.join(&b';');
                if !text.is_empty() {
                    self.screen.set_text_size(osc66_size(metadata));
                    for c in String::from_utf8_lossy(&text).chars() {
                        vte::Perform::print(self, c);
                    }
                    self.screen.set_text_size(crate::TextSize::Normal);
                }
            }
            [b"52", ty, data] => match (ty.iter().all(|c| CLIPBOARD_SELECTOR.contains(c)), *data) {
                (true, b"?") => {
                    self.callbacks.paste_from_clipboard(&mut self.screen, ty);
                }
                (true, data) if data.iter().all(|c| BASE64.contains(c)) => {
                    self.callbacks.copy_to_clipboard(&mut self.screen, ty, data);
                }
                _ => {
                    self.callbacks.unhandled_osc(&mut self.screen, params);
                }
            },
            _ => {
                self.callbacks.unhandled_osc(&mut self.screen, params);
            }
        }
    }
}

/// The size `OSC 66` metadata (`s=<scale>:w=<width>`, either optional) asks
/// for: a scale of 2 or more doubles the text both ways, a width of 2 or more
/// at the normal scale only widens it.
fn osc66_size(metadata: &[u8]) -> crate::TextSize {
    let mut scale = 1u8;
    let mut width = 0u8;
    for part in String::from_utf8_lossy(metadata).split(':') {
        if let Some(v) = part.strip_prefix("s=") {
            scale = v.parse().unwrap_or(1);
        } else if let Some(v) = part.strip_prefix("w=") {
            width = v.parse().unwrap_or(0);
        }
    }
    if scale >= 2 {
        crate::TextSize::DoubleHeight
    } else if width >= 2 {
        crate::TextSize::DoubleWidth
    } else {
        crate::TextSize::Normal
    }
}

fn canonicalize_params_1(params: &vte::Params, default: u16) -> u16 {
    let first = params.iter().next().map_or(0, |x| *x.first().unwrap_or(&0));
    if first == 0 {
        default
    } else {
        first
    }
}

/// How many tab stops a CHT or CBT moves over on a row of `cols` columns:
/// its count, no more than the row has stops.
fn tab_count(params: &vte::Params, cols: u16) -> u16 {
    canonicalize_params_1(params, 1).min(cols / 8 + 1)
}

fn canonicalize_params_2(params: &vte::Params, default1: u16, default2: u16) -> (u16, u16) {
    let mut iter = params.iter();
    let first = iter.next().map_or(0, |x| *x.first().unwrap_or(&0));
    let first = if first == 0 { default1 } else { first };

    let second = iter.next().map_or(0, |x| *x.first().unwrap_or(&0));
    let second = if second == 0 { default2 } else { second };

    (first, second)
}

fn canonicalize_params_decstbm(params: &vte::Params, size: crate::grid::Size) -> (u16, u16) {
    let mut iter = params.iter();
    let top = iter.next().map_or(0, |x| *x.first().unwrap_or(&0));
    let top = if top == 0 { 1 } else { top };

    let bottom = iter.next().map_or(0, |x| *x.first().unwrap_or(&0));
    let bottom = if bottom == 0 { size.rows } else { bottom };

    (top, bottom)
}
