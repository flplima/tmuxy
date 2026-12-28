# Patches against upstream vt100 0.16.2

This directory is a fork of the `vt100` crate (crates.io `vt100-0.16.2`,
https://github.com/doy/vt100-rust), wired into the workspace through
`[patch.crates-io]` in the root `Cargo.toml`. Only `src/` differs from the
published crate. Each change below exists because tmux lays text out one way
and upstream vt100 another, and tmuxy re-emulates tmux's output cell for cell
(see `docs/RICH-RENDERING.md`, "Character width parity").

## `grid.rs`

- **`scroll_delta`**: a monotonic `i64` counter of whole-screen scrolls (+1 per
  row scrolled off the top, −1 per reverse scroll), exposed as
  `Grid::scroll_delta` and `Screen::scroll_delta`. Scrolls inside an active
  scroll region do not count. tmuxy-core shifts image placements by the delta
  between two reads so a picture stays on the text it was drawn beside.
- **Cursor-preserving vertical reflow in `set_size`**: shrinking first drops
  rows below the cursor, and only then scrolls rows off the top into
  scrollback; growing pulls rows back out of scrollback. Upstream's
  `Vec::resize` truncated at the bottom and lost the rows for good, which
  rendered a pane empty after un-zooming. Covered by
  `tests/pane_reflow_parity.rs` and `tests/zoom_resize_probe.rs` in tmuxy-core.
  Growing also clamps the scrollback view offset to the history left above
  the screen, so a view scrolled back further than that cannot underflow
  `visible_rows` (`tests/degenerate_size.rs`).
- **An unused alternate screen holds no rows**: `Grid::free_rows` drops them,
  `Screen` calls it when the application leaves the alternate screen (tmux
  drops it then too, so re-entering with `?47` starts blank), and `set_size`
  leaves a grid with no rows unallocated instead of filling it on every
  resize. Upstream kept a full grid per pane that had ever run a full-screen
  program, and allocated one on the first resize for panes that never had.
  Covered by `tests/terminal_fidelity.rs` in tmuxy-core.
- **Scrollback rows keep only what they show**: a row moving off the screen
  goes through `Grid::push_scrollback`, which drops its blank tail
  (`Row::trim_blank_tail`); every way back onto a screen already resizes the
  row to the grid's width. A full-width row per line of `seq` output was most
  of a pane's memory at 256 rows of reflow history. Covered by
  `tests/terminal_fidelity.rs` in tmuxy-core.
- **`col_back_tab`**: moves to the previous multiple-of-8 tab stop, for CBT.
- **No zero-sized grid**: `Grid::new` and `Grid::set_size` make a zero side
  one (`Size::at_least_one`). Every cursor clamp and the scroll region are
  `side - 1`, so a 0-row or 0-column parser panicked on its first resize or
  write; tmuxy-core no longer guards each call
  (`tests/degenerate_size.rs`).
- **`col_wrap` on degenerate grids**: saturating arithmetic and an `if let`
  instead of an `unwrap`, so a one-row or one-column grid cannot underflow or
  panic (`tests/degenerate_size.rs`).
- **The widest grid**: `col_tab` adds its 8 with saturation, so a tab from
  the last stop of a 65,535-column grid stops at the edge instead of
  overflowing `u16`. `insert_cells`, `insert_lines` and `scroll_down` stop
  their loops at the row or region, as `delete_cells`, `delete_lines` and
  `scroll_up` already did: a count past that changes nothing more, and
  `CSI 65535 @`/`L`/`T` no longer makes 65,535 passes (`tests/degenerate_size.rs`).

## `perform.rs`

- Extra CSI dispatches: **HPA** (`` ` ``, as CHA), **HPR** (`a`, as CUF),
  **CHT** (`I`), **CBT** (`Z`), **REP** (`b`, repeats the last printed graphic
  character, tracked in a new `last_char` field) and **HVP** (`f`, as CUP).
  REP follows tmux's `INPUT_CSI_REP`: it repeats only a character printed
  right before it (any control, escape, CSI — REP included — or OSC clears
  `last_char`), and no further than the end of the line, so a huge count
  neither wraps where tmux did not nor costs 65,535 writes. CHT and CBT stop
  counting at the row's tab stops (one per 8 columns), for the same reason.

## Hyperlinks and text sizes are cell attributes

Upstream drops OSC 8 and OSC 66; tmuxy-core used to strip them before vt100
saw the bytes and keep its own map of which cell carried which link, which
then had to be fed a character at a time, shifted on every scroll, dropped on
a screen switch and checked against the text under it. Now the cell carries
them, so they move, reflow, scroll and get overwritten with their text.

- **`attrs.rs`**: `Attrs::link`, a `LinkId` (4 bytes, kept as bytes so the
  cell stays byte-aligned), and `TextSize` (`Normal`, `DoubleWidth`,
  `DoubleHeight`) in two free bits of `mode`. `Cell` grows from 32 to 36
  bytes. `Cell::text_size` reads the size.
- **`hyperlinks.rs`**: the screen's link table, id → URL. As in tmux, ids only
  grow and the oldest link is forgotten past `MAX_HYPERLINKS` (5000, tmux's
  number) or `MAX_HYPERLINK_BYTES` (1 MiB of URLs); a cell under a forgotten
  link reads as having none, never someone else's. A URL longer than
  `MAX_HYPERLINK_URL_BYTES` (2 KiB, VTE's and kitty's cap) opens no link.
  Each URL is an `Arc<str>`, and `Screen::hyperlink_shared` hands it out, so
  a reader that copies cells out holds one URL per link, not one per cell.
  Reopening the newest link (an application repainting a frame) reuses its
  entry.
- **`screen.rs`**: a pen beside the SGR attributes, `pen_link` and `pen_size`,
  that `SGR 0` and DECSC/DECRC leave alone (`ls --hyperlink --color` resets
  its colours inside a link). Only a drawn character and its wide
  continuation take the pen; an erase, and the cells a write clears around it,
  get none. `Screen::hyperlink(&Cell)` resolves a cell's URL;
  `Screen::set_cell_text_size` lets a capture refill put a size back.
- **`perform.rs`**: `OSC 8 ; params ; url` sets the pen's link (an empty URL
  closes it); a URL that filled all 16 of vte's OSC pieces may have lost its
  tail, so it opens nothing. `OSC 66 ; s=<n>:w=<n> ; text` prints `text` at
  `DoubleHeight` (`s` ≥ 2) or `DoubleWidth` (`w` ≥ 2). OSC 0, 1 and 2 pass
  the whole title, `;` included, to the callbacks: vte splits the string at
  every `;`, and upstream dropped any title with one in it.

Covered by `tests/terminal_fidelity.rs` and
`src/control_mode/state/tests_hyperlinks.rs` in tmuxy-core.

## `screen.rs`

- **Port of tmux's `screen_write_combine`** (`Screen::combine`, replacing
  upstream's width-0 branch of `text`): a zero-width joiner, VS16 or a
  combining mark merges into the cell before the cursor; so does the character
  that follows a ZWJ, a skin-tone modifier after an emoji it may attach to
  (tmux's `utf8_should_combine` table), and the second regional indicator of a
  flag. VS16 and a completed pair widen a narrow cell to two columns, the way
  tmux does with `variation-selector-always-wide on`. U+3164 HANGUL FILLER is
  dropped, as tmux drops it. Covered by the `zwj_*`, `regional_indicator_*` and
  `skin_tone_*` tests in tmuxy-core.
- **Wide-continuation background**: the second half of a wide character is
  cleared with the character's own attributes rather than the defaults, so a
  wide glyph on a coloured row (an editor's cursor line) leaves no
  default-background hole beside it.
- **Width clamp**: a character is never wider than the grid, and a zero-column
  grid draws nothing instead of indexing a cell that does not exist. The cell
  takes the clamped width, so a wide character in a one-column grid is a
  narrow cell; marked wide, the next write or erase over it reached for a
  continuation column that does not exist and panicked
  (`tests/degenerate_size.rs`).
- **`Screen::take_scrollback` / `restore_scrollback`** (`Grid` has the same
  pair): the rows above the screen moved from one screen to another, so
  tmuxy can rebuild a pane's screen from a `capture-pane` without forgetting
  the history that scrolled off it — which is all the history an observer has.
- **DECSCUSR** (`CSI Ps SP q`, dispatched in `perform.rs`): the cursor style
  the application last asked for, `Screen::cursor_shape`. tmuxy draws the
  cursor itself and used to scan the raw bytes for the sequence beside the
  parser; the parser is where every other escape is read.
- **SGR-Pixels mouse encoding** (`CSI ? 1016 h` / `l`):
  `MouseProtocolEncoding::SgrPixels`, set and cleared like 1006. A program
  that sets it wants SGR mouse reports with the position in pixels, so
  tmuxy-core tells the UI to send them that way. Upstream ignored the mode.
  Covered by the `sgr_pixels_*` tests in tmuxy-core.

## Removed: the serializers

tmuxy reads the screen cell by cell and never turns one back into a byte
stream, so upstream's `Screen::{state,contents,rows,input_mode,attributes,
cursor_state}_formatted`, `Screen::{state,contents,rows,input_mode}_diff`,
the `Grid`, `Row` and `Attrs` writers behind them, and the whole `term`
module (the escape-code builders, with the `itoa` dependency) are gone —
about 1,300 lines no caller reached. `Screen::contents`, `rows`,
`cursor_position` and the cell accessors stay.

## `row.rs`

- **Shrinking a row drops a wide character it cuts in half**: `Row::resize`
  goes through `truncate` when it shortens the row, as `insert_cells` already
  did. Upstream's `Vec::resize` left the first half in the last column still
  marked wide, and the next write or erase there indexed its continuation
  one past the end of the row — a panic from narrowing a pane over CJK text
  or an emoji. `truncate` no longer indexes the cell before an empty row, and
  `clear_wide` and `erase` look the other half up with checked arithmetic, so
  a stale wide flag at the edge clears nothing instead of panicking.
  Covered by `tests/degenerate_size.rs` in tmuxy-core.

## `parser.rs`

- **An OSC has a length cap**, `MAX_OSC_BYTES` (4 MiB, above the 2 MiB
  clipboard write tmuxy honours). vte 0.15 built with `std` keeps an OSC's
  bytes in a `Vec` with no cap (its 1024-byte bound exists only without
  `std`), so `ESC ]` followed by output that never ends it grew that buffer
  for as long as the output ran. `Parser::advance` follows the stream the
  way vte reads an OSC (`ESC ]` opens one; BEL, CAN, SUB or ESC ends it); at
  the cap it starts vte afresh, dropping the OSC undispatched, and skips the
  rest of it, its BEL too, as tmux discards an OSC past its input buffer.
  Covered by `control_mode/osc/tests.rs` in tmuxy-core.

## DEC line sizes

- **`ESC # 3`..`ESC # 6`** (DECDHL top and bottom, DECSWL, DECDWL) set a
  per-row `LineSize` (`row.rs`, re-exported from `lib.rs`), dispatched in
  `perform.rs`'s `esc_dispatch` beside DECALN; upstream ignored them.
  `Screen::row_line_size`, `set_row_line_size` and `dec_line_size` read and
  write it. tmux keeps the size but strips it from a `capture-pane`, so
  tmuxy-core puts it back after a capture and draws the row at its size
  (`control_mode/state/pane_output.rs`).

## `cell.rs`

- `Cell::can_append` makes the fixed content buffer's capacity check exact (the
  character's UTF-8 length, not a constant margin) and is shared with
  `combine`; `set_wide` is `pub(crate)` so the widen path can use it.

## Strikethrough, underline styles and underline colour (`SGR 9`, `4:0`–`4:5`, `21`, `58`/`59`)

Upstream ignores `SGR 9`/`29` (strikethrough), `SGR 4:n` / `21` underline
variants (double, curly/undercurl, dotted, dashed), and `SGR 58`/`59`
underline colour. Neovim diagnostics and markdown/diff views emit these
through tmux's `%output` and `capture-pane -e`.

- **`attrs.rs` / `cell.rs` / `lib.rs`**: adds `UnderlineStyle` (`None`,
  `Single`, `Double`, `Curly`, `Dotted`, `Dashed`), `Attrs::ulcolor`, and the
  strikethrough bit in `Attrs::mode` (`Cell` grows from 36 to 41 bytes, still
  byte-aligned). Exposed as `Cell::underline_style`, `Cell::strikethrough`,
  and `Cell::ulcolor`; `Cell::underline` remains `true` for any non-`None`
  style.
- **`screen.rs`**: `sgr` handles `4:0`–`4:5`, `21`, `9`/`29`, and `58`/`59`
  (colon-separated with or without a colourspace id, and semicolon-separated
  as tmux's `capture-pane -e` emits them).
