//! What the session's current window is, as the monitor's guard reads it
//! (`monitor_core::current_window`): tmux numbers chrome windows (floats,
//! sidebars, hidden windows) among the tabs, so a step or an index can make
//! one current, and no tab is drawn then.

use super::*;
use crate::WindowType;

/// The session's current window, as far as the guard can tell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CurrentWindow {
    /// No session id yet, no current window, or one no `list-windows` row
    /// has described: before the id, another session group member's
    /// `%session-window-changed` can be taken for this session's (M9).
    Unknown,
    Tab(WindowId),
    /// A float, a sidebar or a hidden window.
    Chrome(WindowId),
}

/// How often the session's focus, its current window and that window's active
/// pane, has moved since this monitor started: `TmuxState::focus_rev`. tmux
/// reports every move in the order it made them, so the count says whether a
/// state holds a move a client asked for or is from before it.
#[derive(Debug, Default)]
pub(super) struct FocusMoves {
    last: (Option<WindowId>, Option<crate::PaneId>),
    pub(super) count: u64,
}

fn is_chrome(window: &WindowState) -> bool {
    window.window_type.is_some_and(|t| t != WindowType::Tab)
}

impl StateAggregator {
    /// Count the step just taken if it moved the focus. Taken on each step,
    /// not each emission: a move there and back between two emissions is two.
    pub(super) fn count_focus_move(&mut self) {
        let focus = (self.active_window_id.clone(), self.active_pane_id());
        if focus != self.focus_moves.last {
            self.focus_moves.last = focus;
            self.focus_moves.count += 1;
        }
    }

    /// The client's session as a target tmux reads as that session alone:
    /// its id (`$3`) from the client's latest `%session-changed`, which a
    /// rename leaves and a `switch-client` moves; its whole name (`=work`)
    /// before, as tmux last named it. `None` while neither is known.
    pub fn session_target(&self) -> Option<String> {
        match self.session_id.as_ref() {
            Some(id) => Some(id.clone()),
            None if self.session_name.is_empty() => None,
            None => Some(format!("={}", self.session_name)),
        }
    }

    /// The id (`$3`) of the session the client is on, from its latest
    /// `%session-changed`; `None` before the first.
    pub fn session_id(&self) -> Option<&str> {
        self.session_id.as_deref()
    }

    /// Drop a window's `@tmuxy-window-type` optimistically when the client
    /// sends `set-option -u -w -t <window> @tmuxy-window-type` (promoting a
    /// float into a tab): the `select-window` in the same command list emits
    /// `%session-window-changed` before the trailing `list-windows` lands, and
    /// M17 would otherwise bounce the session back to the parent tab. The
    /// trailing `list-windows` reconciles the tag authoritatively.
    pub fn clear_window_type(&mut self, window_id: &WindowId) {
        if let Some(window) = self.windows.get_mut(window_id) {
            window.window_type = None;
        }
    }

    pub fn current_window(&self) -> CurrentWindow {
        let window = self
            .session_id
            .as_ref()
            .and(self.active_window_id.as_ref())
            .and_then(|id| self.windows.get(id))
            .filter(|w| w.listed);
        match window {
            None => CurrentWindow::Unknown,
            Some(w) if is_chrome(w) => CurrentWindow::Chrome(w.id.clone()),
            Some(w) => CurrentWindow::Tab(w.id.clone()),
        }
    }

    /// The tab made current in place of the chrome window `chrome`: the tab
    /// a float is drawn over (`@tmuxy-float-parent`), else `before`, the tab
    /// that was current last, else the first tab. None when the session
    /// holds no tab.
    pub fn tab_in_place_of(
        &self,
        chrome: &WindowId,
        before: Option<&WindowId>,
    ) -> Option<WindowId> {
        let is_tab = |id: &&WindowId| {
            self.windows
                .get(*id)
                .is_some_and(|w| w.listed && !is_chrome(w))
        };
        let parent = self.windows.get(chrome)?.float_parent.as_ref();
        parent
            .filter(is_tab)
            .or(before.filter(is_tab))
            .cloned()
            .or_else(|| {
                self.windows
                    .values()
                    .filter(|w| w.listed && !is_chrome(w))
                    .min_by_key(|w| w.index)
                    .map(|w| w.id.clone())
            })
    }
}
