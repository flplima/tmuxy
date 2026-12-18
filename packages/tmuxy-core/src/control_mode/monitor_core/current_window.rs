//! A chrome window never stays the session's current window (M17). tmux
//! numbers floats, sidebars and hidden windows among the tabs, so whatever
//! steps or counts windows (`next-window` typed in a pane, a user's binding,
//! `select-window -t :=2` in a script) can make one current, and then no tab
//! is drawn: the float's tab goes blank, or the sidebar's tree is drawn
//! across it with the keys going to it. tmuxy itself never makes one current
//! (each is made with `break-pane -d`, and a key for a float the keyboard is
//! in is pinned to its pane alone), so the monitor selects a tab again
//! through its own connection.
//!
//! Each monitor corrects its own session: the web server's one, shared by
//! every page, and each desktop window's member of its session group, whose
//! current window is its own (M9).

use super::*;
use crate::control_mode::state::CurrentWindow;

impl<W> MonitorCore<W> {
    /// Run after every step. A chrome window is corrected once each time it
    /// is made current: a list sent before the correction ran still reports
    /// it, and asking again would only repeat the select.
    pub(super) fn keep_a_tab_current(&mut self) -> Option<Action<W>> {
        let chrome = match self.aggregator.current_window() {
            CurrentWindow::Chrome(id) => id,
            CurrentWindow::Tab(id) => {
                self.tab_before = Some(id);
                self.replaced = None;
                return None;
            }
            CurrentWindow::Unknown => {
                self.replaced = None;
                return None;
            }
        };
        if self.replaced.as_ref() == Some(&chrome) {
            return None;
        }
        let tab = self
            .aggregator
            .tab_in_place_of(&chrome, self.tab_before.as_ref())?;
        let session = self.aggregator.session_target()?;
        debug!(from = %chrome, to = %tab, "a chrome window was made current; selecting a tab");
        self.replaced = Some(chrome);
        Some(Action::Send(vec![format!(
            "select-window -t {}",
            crate::tmux_quote(&format!("{session}:{tab}"))
        )]))
    }
}
