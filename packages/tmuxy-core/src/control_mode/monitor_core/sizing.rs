//! Sizing every window to the client's viewport: tmuxy sets `window-size
//! manual`, so tmux sizes nothing on its own, and an untargeted `resizew`
//! only reaches the session's current window.

use super::*;
use tracing::warn;

/// The window was set to `window-size manual` when the aggregator first saw
/// it (`window_setup_commands`), so tmux keeps the size.
pub(super) fn resize_command(window_id: &WindowId, (cols, rows): (u32, u32)) -> String {
    format!("resizew -t {window_id} -x {cols} -y {rows}")
}

/// Bounds a size tmux will not take, which would otherwise be a `resizew` on
/// every control-mode report for the session's life.
pub(super) const MAX_RESIZE_ATTEMPTS: u8 = 3;

/// `actual` is what tmux reports the window's grid to be (`None` before any
/// pane of it has been seen), `asked` the size last requested, how many times
/// running, and how many `list-panes` had been sent when it was last asked;
/// `reports` is how many of them tmux has answered now. tmux's report is the
/// authority, because a `resizew` can be dropped.
///
/// An ask is judged by the answer to a list sent after it: tmux reports
/// nothing in the first steps of an attach, and counting steps spent the
/// whole budget before the first report, leaving a phone-width client at the
/// control-mode PTY's 200 columns. A list already on its way when the window
/// was asked reports it as it was, and judged by that, every window the
/// client resized was asked twice.
pub(super) fn needs_resize(
    actual: Option<(u32, u32)>,
    desired: (u32, u32),
    asked: Option<((u32, u32), u8, u64)>,
    reports: u64,
) -> bool {
    if actual == Some(desired) {
        return false;
    }
    match asked {
        Some((prev, tries, asked_at)) if prev == desired => {
            reports > asked_at && tries < MAX_RESIZE_ATTEMPTS
        }
        _ => true,
    }
}

/// A float's window size: the side its tags name, held to the viewport (a
/// float wider than the screen is drawn clipped, and a program in it should
/// still fit what can be seen), and the viewport's own on a side they leave
/// open. Never less than a cell.
pub(super) fn float_size(
    (float_cols, float_rows): (Option<u32>, Option<u32>),
    (cols, rows): (u32, u32),
) -> (u32, u32) {
    let side = |own: Option<u32>, viewport: u32| own.map_or(viewport, |n| n.min(viewport)).max(1);
    (side(float_cols, cols), side(float_rows, rows))
}

impl<W> MonitorCore<W> {
    /// A sidebar is sized to its own column ([`sidebar_dock`]): docked beside
    /// the pane grid, a full-width shell would wrap at the viewport's columns
    /// while the UI draws it 40 cells wide.
    ///
    /// [`sidebar_dock`]: crate::constants::sidebar_dock
    ///
    /// A float is sized to the grid its tags name
    /// ([`crate::constants::float_grid::size`]), never past the viewport: the UI draws it
    /// that many cells wide and tall over the tab, so a pane left at the
    /// viewport's size had a full-screen program draw most of itself outside
    /// the float's box.
    pub(super) fn size_windows(&mut self) -> Option<Action<W>> {
        let (cols, rows) = self.client_size?;
        let desired = self.desired_sizes((cols, rows));
        if desired.is_empty() {
            return None;
        }
        let live: HashSet<&WindowId> = desired.iter().map(|(wid, _)| wid).collect();
        self.resize_attempts.retain(|wid, _| live.contains(wid));
        self.resize_given_up.retain(|wid| live.contains(wid));
        let reports = self.aggregator.pane_reports;
        let sent = self.pane_lists_sent;
        let pending: Vec<&(WindowId, (u32, u32))> = desired
            .iter()
            // A window a stack verb is reshaping is sized by its own
            // `resizew`; tmux's report of a step before it is no measure.
            .filter(|(wid, size)| {
                !self.aggregator.is_shifting(wid)
                    && needs_resize(
                        self.aggregator.window_extent(wid),
                        *size,
                        self.resize_attempts.get(wid).copied(),
                        reports,
                    )
            })
            .collect();
        if pending.is_empty() {
            // A window still the wrong size has stopped being asked: said
            // once, since silence here looks like success while the client
            // draws a grid tmux never agreed to.
            for (wid, size) in &desired {
                let actual = self.aggregator.window_extent(wid);
                if actual == Some(*size) || self.aggregator.is_shifting(wid) {
                    continue;
                }
                let tries = self.resize_attempts.get(wid).map_or(0, |a| a.1);
                if tries >= MAX_RESIZE_ATTEMPTS && self.resize_given_up.insert(wid.clone()) {
                    warn!(
                        window = %wid,
                        wanted = ?size,
                        actual = ?actual,
                        tries,
                        "tmux will not take this window size; no longer asking"
                    );
                }
            }
            return None;
        }
        debug!(
            count = pending.len(),
            cols, rows, "applying client size to windows"
        );
        let mut commands = Vec::with_capacity(pending.len());
        for (wid, size) in pending {
            self.resize_given_up.remove(wid);
            commands.push(resize_command(wid, *size));
            // A stack's rows folded again at the new size, in the same batch.
            commands.extend(self.aggregator.fold_layout_command(wid, *size));
            match self.resize_attempts.get_mut(wid) {
                Some(entry) if entry.0 == *size => {
                    entry.1 = entry.1.saturating_add(1);
                    entry.2 = sent;
                }
                _ => {
                    self.resize_attempts.insert(wid.clone(), (*size, 1, sent));
                }
            }
        }
        Some(Action::Send(commands))
    }

    /// The size each sized window is asked for at the client's `(cols, rows)`.
    fn desired_sizes(&self, (cols, rows): (u32, u32)) -> Vec<(WindowId, (u32, u32))> {
        let (viewport_windows, sidebar_windows, float_windows) =
            self.aggregator.window_ids_by_sizing();
        // A sidebar runs the full height of the app body in its own column
        // width. It keeps the viewport's rows unless the client set the rows
        // its column holds (the dock's rows are shorter than the pane grid's
        // — see `tmux_options::SIDEBAR_ROWS`).
        // A stacked tab is taller than the viewport by the lines its folded
        // rows take past the two rows the client draws them in
        // (`layout::fold_extra_rows`), so its open row keeps the viewport's
        // rows minus two. A float is sized from the viewport, never from it.
        viewport_windows
            .into_iter()
            .map(|wid| {
                let extra = self.aggregator.fold_extra_rows(&wid);
                (wid, (cols, rows + extra))
            })
            .chain(
                sidebar_windows
                    .into_iter()
                    .map(|(wid, sidebar_cols, sidebar_rows)| {
                        (wid, (sidebar_cols, sidebar_rows.unwrap_or(rows).max(1)))
                    }),
            )
            .chain(
                float_windows
                    .into_iter()
                    .map(|(wid, float_cols, float_rows)| {
                        (wid, float_size((float_cols, float_rows), (cols, rows)))
                    }),
            )
            .collect()
    }
}
