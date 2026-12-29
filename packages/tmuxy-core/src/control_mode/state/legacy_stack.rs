//! The one-time repair of a stack an older tmuxy left behind.
//!
//! Stacked Panes were the core's own: a window marked with
//! `@tmuxy-collapsible` kept every first-level row but the open one folded to
//! its header. A plugin does that now, so a window an old server or a
//! restored snapshot still has marked would keep its rows one line high with
//! nothing to open them. Such a window has its first-level rows evened and
//! the option unset, and the person is told once where the stacks went. A
//! zoomed window waits until it unzooms; one a plugin's layout also arranges
//! only loses the old option.
//!
//! Several monitors can be attached to one server, a desktop window each, so
//! each repair is one line tmux runs only while the option is still set, and
//! the notice is claimed in tmux by the first monitor to get there.
//!
//! This can go after a release or two, with `tmux_options::LEGACY_STACK`,
//! `WindowColumn::LegacyStack` and `WindowState::legacy_stack`.

use super::*;
use crate::constants::tmux_options::LEGACY_STACK;
use crate::layout::{parse, serialize, Node};
use crate::WindowType;

/// What the person is told, once per server.
pub(super) const NOTICE_TEXT: &str = "Stacked panes are now a plugin: see tmuxy.sh/plugins";

/// The global option the notice is claimed by: the first monitor to find it
/// empty writes its own token there, and only the monitor that reads its own
/// token back shows the notice.
const NOTICE_CLAIM: &str = "@tmuxy-stack-notice";

/// Printed with the claim's value after it, read back by the monitor.
pub(super) const NOTICE_MARKER: &str = "TMUXY_STACK_NOTICE";

impl StateAggregator {
    /// The lines that repair every marked window (`only_window`'s alone when
    /// given), the notice's claim and its read ahead of the first one that
    /// evens rows.
    pub(super) fn legacy_stack_repairs(&mut self, only_window: Option<&WindowId>) -> Vec<String> {
        let marked: Vec<WindowId> = self
            .windows
            .values()
            .filter(|w| w.legacy_stack && !w.zoomed && only_window.is_none_or(|o| *o == w.id))
            .filter(|w| w.window_type.is_none_or(|t| t == WindowType::Tab))
            .filter(|w| !self.is_shifting(&w.id))
            .map(|w| w.id.clone())
            .collect();
        let mut lines = Vec::new();
        for wid in marked {
            let Some(window) = self.windows.get_mut(&wid) else {
                continue;
            };
            window.legacy_stack = false;
            let even = (window.layout_tag.is_none()).then(|| even_first_level(&window.layout));
            if even.is_some() && self.legacy_stack_claim.is_none() {
                let claim = crate::random::token();
                lines.push(format!(
                    "if-shell -F '#{{==:#{{{NOTICE_CLAIM}}},}}' {{ set-option -g {NOTICE_CLAIM} {claim} }}"
                ));
                lines.push(format!(
                    "display-message -p '{} #{{{NOTICE_CLAIM}}}'",
                    self.markers.tag(NOTICE_MARKER)
                ));
                self.legacy_stack_claim = Some(claim);
            }
            let select = even
                .flatten()
                .map(|layout| format!("select-layout -t {wid} '{layout}' ; "))
                .unwrap_or_default();
            lines.push(format!(
                "if-shell -F -t {wid} '#{{{LEGACY_STACK}}}' {{ {select}set-option -wu -t {wid} {LEGACY_STACK} }}"
            ));
        }
        lines
    }

    /// The notice, when the claim tmux holds is this monitor's.
    pub(super) fn legacy_stack_noticed(&self, claim: &str) -> ProcessEventResult {
        let ours = self.legacy_stack_claim.as_deref() == Some(claim);
        ProcessEventResult {
            messages: ours.then(|| NOTICE_TEXT.to_string()).into_iter().collect(),
            ..Default::default()
        }
    }
}

/// The layout with its first-level rows sharing the height evenly, the
/// remainder to the first rows as tmux's own `even-vertical` does; what is
/// nested in a row keeps its proportions, which `even-vertical` would
/// flatten. None when the root is not rows, the rows are already even within
/// a line, or a row cannot fit its share.
fn even_first_level(layout: &str) -> Option<String> {
    let mut root = parse(layout)?;
    let Node::Split {
        w,
        h,
        x,
        y,
        vertical: true,
        children,
    } = &mut root
    else {
        return None;
    };
    let n = children.len() as u32;
    let room = h.checked_sub(n - 1)?;
    let heights: Vec<u32> = (0..n).map(|k| room / n + u32::from(k < room % n)).collect();
    if children
        .iter()
        .zip(&heights)
        .any(|(row, h)| row.min_height() > *h)
        || children
            .iter()
            .zip(&heights)
            .all(|(row, h)| row.h().abs_diff(*h) <= 1)
    {
        return None;
    }
    let mut cy = *y;
    for (row, height) in children.iter_mut().zip(heights) {
        row.fit(*w, height, *x, cy);
        cy += height + 1;
    }
    Some(serialize(&root))
}

#[cfg(test)]
#[path = "tests_legacy_stack.rs"]
mod tests;
