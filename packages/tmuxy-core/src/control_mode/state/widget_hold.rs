//! A widget's marker is never sent as terminal text.
//!
//! `tmuxy-widget` sets the pane's `@tmuxy-pane-widget` tag, then prints the
//! marker. The marker is `%output` and arrives at once; the tag rides
//! `list-panes`, which only the pane subscription asks for, and tmux checks a
//! subscription about once a second. In between, the pane went out as a
//! terminal showing its raw marker lines (`__TMUXY_WIDGET__:preview`,
//! `__FILE__:…`) for a fraction of a second, then turned into the widget.
//!
//! So a pane with no tag whose screen starts showing a marker is held: the
//! panes are listed again at once, and until tmux answers, the pane is sent
//! with the marker row and every row under it blank. tmux answers in order,
//! and the tag was set before the marker was printed, so the answer carries
//! the tag when a widget asked for it: the pane goes out as the widget, its
//! marker and tag in the same update. A marker some other program printed (a
//! `cat` of a crafted file) has no tag, and is shown as the terminal text it
//! is once the answer lands: the hold lasts one round trip and grants nothing.
//!
//! A row counts while it is only the start of a marker too, so a marker split
//! across two `%output` chunks, or wrapped over the rows of a narrow pane, is
//! not drawn half-way either.

use super::PaneState;
use crate::constants::WIDGET_MARKER;
use crate::{PaneContent, TerminalCell};

/// A cell's text, `""` for a blank one: read in place, with nothing
/// allocated, since every output of a pane with no tag is looked at.
fn cell_text(screen: &vt100::Screen, row: u16, col: u16) -> &str {
    screen
        .cell(row, col)
        .map_or("", |cell| cell.contents().trim_start_matches(' '))
}

/// A row's text from its first non-blank cell, trailing blanks off; `None`
/// for a row that cannot start a marker. Most rows are turned away on their
/// first non-blank cell.
fn marker_start(screen: &vt100::Screen, row: u16) -> Option<String> {
    let cols = screen.size().1;
    let first = WIDGET_MARKER.chars().next()?;
    let start = (0..cols).find(|&col| !cell_text(screen, row, col).is_empty())?;
    if !cell_text(screen, row, start).starts_with(first) {
        return None;
    }
    let text: String = (start..cols)
        .map(|col| crate::screen_cell_char(screen, row, col))
        .collect();
    let text = text.trim_end();
    (text.starts_with(WIDGET_MARKER) || WIDGET_MARKER.starts_with(text)).then(|| text.to_string())
}

/// The first row holding a marker or the start of one, and whether it is
/// `whole`: the marker and widget name, nothing after them. A marker wider
/// than the pane wraps over the rows below it, which are joined to it as the
/// client joins them (`domain/paneWidget.ts`).
fn marker_row(screen: &vt100::Screen, whole: &str) -> Option<(u16, bool)> {
    let (rows, cols) = screen.size();
    // A capture's rows carry no wrap flag: a row filled to its last column
    // is taken as wrapped, as the client takes it.
    let wraps = |row| screen.row_wrapped(row) || !cell_text(screen, row, cols - 1).is_empty();
    (0..rows).find_map(|row| {
        let mut text = marker_start(screen, row)?;
        let mut last = row;
        while text.len() < whole.len() && wraps(last) && last + 1 < rows {
            last += 1;
            text.extend((0..cols).map(|col| crate::screen_cell_char(screen, last, col)));
        }
        let is_whole = text
            .strip_prefix(whole)
            .is_some_and(|rest| rest.trim().is_empty());
        Some((row, is_whole))
    })
}

impl PaneState {
    /// Look at the screen after it changed: whether a hold starts now, which
    /// asks the aggregator for a `list-panes`. Only a marker that has just
    /// appeared on a pane with no tag starts one.
    pub(in crate::control_mode) fn note_widget_marker(&mut self) -> bool {
        let shown = self.pane_widget.is_none()
            && marker_row(self.terminal.screen(), WIDGET_MARKER).is_some();
        let starts = shown && !self.widget_marker_shown;
        self.widget_marker_shown = shown;
        self.widget_hold |= starts;
        starts
    }

    /// A `list-panes` answer landed: the tag it carried, or its absence, is
    /// the truth about the marker. Whether the pane was held.
    pub(in crate::control_mode) fn release_widget_hold(&mut self) -> bool {
        std::mem::take(&mut self.widget_hold)
    }

    /// The rows sent while the pane is held, or while a tagged pane's marker
    /// is not whole yet (its tag came between the two halves of a split
    /// one, which the client would draw as text): the marker row and every
    /// row under it blank, the rows above it as they are.
    pub(super) fn held_content(&self, content: &PaneContent) -> Option<PaneContent> {
        if !self.widget_hold && self.pane_widget.is_none() {
            return None;
        }
        let whole = format!(
            "{WIDGET_MARKER}{}",
            self.pane_widget.as_deref().unwrap_or("")
        );
        let (row, whole) = marker_row(self.terminal.screen(), &whole)?;
        if !self.widget_hold && whole {
            return None;
        }
        let from = usize::from(row);
        let blank = |line: &Vec<TerminalCell>| {
            vec![
                TerminalCell {
                    char: " ".to_string(),
                    style: None,
                };
                line.len()
            ]
        };
        Some(
            content
                .iter()
                .enumerate()
                .map(|(row, line)| {
                    if row < from {
                        line.clone()
                    } else {
                        blank(line)
                    }
                })
                .collect(),
        )
    }
}
