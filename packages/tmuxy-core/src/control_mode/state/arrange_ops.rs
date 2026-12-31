//! Windows kept in shape by a layout [`Arrangement`]: which one a window has
//! and the pane it is arranged around, the commands that arrange it, and the
//! window held still while a client's verb reshapes it (M15). What the shape
//! is belongs to the arrangement (`layout/arrange.rs`).

use super::*;
use std::sync::Arc;

use crate::layout::{row_move_commands, Arrangement, Layouts, RowMove, LAYOUT_DROP_VERB};
use crate::{PaneId, WindowId, WindowType};

impl StateAggregator {
    /// The layouts plugins add, as this machine has them now, and the
    /// commands that arrange every window by them. A window whose layout went
    /// with its plugin has it undone by the module read before, which it
    /// still holds.
    pub fn set_layouts(&mut self, layouts: Layouts) -> Vec<String> {
        self.layouts = layouts;
        for wid in self.windows.keys().cloned().collect::<Vec<_>>() {
            self.name_arrangement(&wid);
        }
        self.arrangement_commands(None)
    }

    /// The plugins' revision, as the last `list-panes` read it.
    pub fn plugins_rev(&self) -> Option<&str> {
        self.plugins_rev.as_deref()
    }

    /// Give `wid` the arrangement its tags ask for; the one it loses is
    /// undone on the next step.
    pub(super) fn name_arrangement(&mut self, wid: &WindowId) {
        let Some(window) = self.windows.get_mut(wid) else {
            return;
        };
        let asked = self.layouts.of(window.layout_tag.as_deref());
        let dropped = asked.is_none();
        let was = std::mem::replace(&mut window.arrangement, asked);
        if let Some(was) = was.filter(|_| dropped) {
            self.undo_pending.push((wid.clone(), was));
        }
    }

    /// The `select-layout` commands that keep arranged windows in shape:
    /// windows whose arrangement just dropped have it undone, and every
    /// arranged tab is arranged around its active pane. Idempotent — a window
    /// already in shape yields nothing, so the %layout-change our own command
    /// causes does not echo another. Zoomed windows are left alone until they
    /// unzoom, and a window a verb is reshaping until its reply is in. An
    /// older tmuxy's stack is repaired here too (`legacy_stack.rs`).
    pub(super) fn arrangement_commands(&mut self, only_window: Option<&WindowId>) -> Vec<String> {
        let mut cmds = Vec::new();
        for (wid, was) in std::mem::take(&mut self.undo_pending) {
            if let Some(layout) = self.windows.get(&wid).and_then(|w| was.undo(&w.layout)) {
                cmds.push(format!("select-layout -t {wid} '{layout}'"));
            }
        }
        let mut moved = Vec::new();
        for wid in self.windows.keys() {
            if only_window.is_some_and(|o| o != wid) || self.is_shifting(wid) {
                continue;
            }
            match self.shape(wid, None) {
                Some((row_move, true)) => moved.push((wid.clone(), row_move)),
                Some((shape, false)) => cmds.push(select_layout(wid, &shape)),
                None => {}
            }
        }
        for (wid, row_move) in moved {
            self.move_panes(&wid, &row_move);
        }
        cmds.extend(self.legacy_stack_repairs(only_window));
        cmds
    }

    /// A shape that moves panes, left for the core to send as one line whose
    /// reply it waits for ([`Self::take_pane_moves`]), the window held until
    /// then as for a verb: a swap sent twice puts the panes back, and tmux
    /// 3.8 reports the window halfway. Nothing is sent when the panes listed
    /// are not yet the layout's; the list on its way asks again.
    ///
    /// The keyboard is given back only when a swap takes it: `swap-pane -d`
    /// leaves it on its `-s` pane and on any pane it does not swap, and a
    /// `select-pane` landing behind a newer focus would undo that one.
    ///
    /// tmux makes the move only while the window holds the panes it was
    /// worked out from. 3.8 reports the split of a `splitw ; breakp` though
    /// the pane is in a window of its own by the time an answer arrives, and
    /// `swap-pane` trades panes across windows: a new tab took a pane of the
    /// one it was opened from. Not made, the reply says how the window is.
    fn move_panes(&mut self, wid: &WindowId, row_move: &RowMove) {
        let (listed, keyboard) = self.listed_and_keyboard(wid);
        let swaps = |keyboard| row_move_commands(wid.as_str(), row_move, &listed, keyboard);
        let Some(mut commands) = swaps(None) else {
            return;
        };
        if let Some(pane) = keyboard {
            let taken = format!(" -t %{pane}");
            if commands.iter().any(|c| c.ends_with(&taken)) {
                commands = swaps(keyboard).unwrap_or(commands);
            }
        }
        // Each on its own: tmux 3.8 loops over panes in an order that is not
        // the window's.
        let all_here = listed.iter().fold("1".to_string(), |rest, pane| {
            format!("#{{&&:#{{m:*%{pane} *,#{{P:#{{pane_id}} }}}},{rest}}}")
        });
        self.landed(wid, row_move);
        self.pane_moves.push(format!(
            "if-shell -F -t {wid} '{all_here}' {{ {} }} ; \
             list-panes -t {wid} -F '{MOVED_FORMAT}'",
            commands.join(" ; ")
        ));
    }

    /// The reply to `reply`'s pane moves: each window as tmux has it behind
    /// the move, in [`MOVED_FORMAT`]. tmux answers a move before it reports
    /// the layout the move made, and a report from before the move can come
    /// in while the window is held, so judged by the last layout reported a
    /// window already in shape was moved again, back to where it was. A move
    /// tmux refused is not tried again until the window changes.
    pub fn panes_moved(&mut self, reply: u64, output: &str, done: bool) {
        if !done {
            self.shifting.retain(|_, tag| *tag != Some(reply));
            return;
        }
        for (index, row) in (0u32..).zip(output.lines()) {
            let mut fields = row.splitn(4, ' ');
            let mut field = || fields.next().unwrap_or_default();
            let (wid, active, pane, layout) = (field(), field() == "1", field(), field());
            let (Ok(wid), Ok(pane)) = (WindowId::parse(wid), PaneId::parse(pane)) else {
                continue;
            };
            if let Some(p) = self.panes.get_mut(&pane) {
                p.index = index;
                p.active = active;
            }
            if active {
                self.layout_set(&wid, layout);
                if let Some(window) = self.windows.get_mut(&wid) {
                    window.active_pane_id = Some(pane);
                }
            }
        }
    }

    /// The lines that move panes since this was last asked, one per window.
    pub fn take_pane_moves(&mut self) -> Vec<String> {
        std::mem::take(&mut self.pane_moves)
    }

    /// The arrangement keeping `wid` in shape now, and the pane it is
    /// arranged around: the window is a tab, and not zoomed (a zoomed window
    /// is left alone until it unzooms). None for every other window.
    fn arranged(&self, wid: &WindowId) -> Option<(Arc<dyn Arrangement>, u32)> {
        let w = self.windows.get(wid)?;
        let arrangement = w.arrangement.clone()?;
        if w.zoomed || w.window_type.is_some_and(|t| t != WindowType::Tab) {
            return None;
        }
        self.panes
            .values()
            .find(|p| p.in_window(wid) && p.active)
            .map(|p| &p.id)
            .or(w.active_pane_id.as_ref())
            .map(|active| (arrangement, active.number()))
    }

    /// How many lines taller than the client, `screen` rows, `wid` is made; zero for a window
    /// that is not arranged, a zoomed one included, so zooming gives the
    /// window the client's size back.
    pub fn extra_rows(&self, wid: &WindowId, screen: u32) -> u32 {
        match (self.arranged(wid), self.windows.get(wid)) {
            (Some((arrangement, active)), Some(w)) => {
                arrangement.extra_rows_on(&w.layout, active, screen)
            }
            _ => 0,
        }
    }

    /// How the window's layout has it drawn; None for one drawn as tmux has
    /// it, a zoomed one included. A window not in shape yet (a split tmux
    /// just told of) is drawn in the shape its `select-layout`, already sent,
    /// gives it: drawn from the one it is leaving, a layout that folds rows
    /// into cards has two rows open, so every card would open for the moment
    /// in between.
    pub(super) fn drawing(&self, wid: &WindowId) -> Option<tmuxy_layout::Drawing> {
        let (arrangement, active) = self.arranged(wid)?;
        let layout = &self.windows.get(wid)?.layout;
        let ahead = (!self.is_shifting(wid)).then(|| self.shape(wid, None));
        let ahead = ahead.flatten().map(|(shape, _)| shape.layout);
        arrangement.draw(ahead.as_ref().unwrap_or(layout), active)
    }

    /// The window in shape, and whether that moves any pane.
    fn shape(&self, wid: &WindowId, size: Option<(u32, u32)>) -> Option<(RowMove, bool)> {
        let (arrangement, active) = self.arranged(wid)?;
        let layout = &self.windows.get(wid)?.layout;
        let shape = RowMove::to(arrangement.arrange(layout, active, size)?)?;
        let moves = crate::layout::parse(layout)?.panes() != shape.order;
        Some((shape, moves))
    }

    /// The `select-layout` that arranges `wid` at `size`, the one a `resizew`
    /// is about to give it: sent right behind the resize, in the same batch,
    /// so tmux never shows the new size with the old shape. None when the
    /// shape moves panes, which the layout tmux reports for the resize asks
    /// for on its own.
    pub fn arrange_command(&self, wid: &WindowId, size: (u32, u32)) -> Option<String> {
        self.shape(wid, Some(size))
            .filter(|(_, moves)| !moves)
            .map(|(shape, _)| select_layout(wid, &shape))
    }

    /// The window's panes in the order tmux lists them, and the pane the
    /// keyboard is on.
    fn listed_and_keyboard(&self, wid: &WindowId) -> (Vec<u32>, Option<u32>) {
        let mut listed: Vec<&PaneState> =
            self.panes.values().filter(|p| p.in_window(wid)).collect();
        listed.sort_by_key(|p| p.index);
        let keyboard = self
            .windows
            .get(wid)
            .and_then(|w| w.active_pane_id.as_ref())
            .or(listed.iter().find(|p| p.active).map(|p| &p.id))
            .map(PaneId::number);
        (listed.iter().map(|p| p.id.number()).collect(), keyboard)
    }

    /// Free `place` in the window's list for a pane a layout names before
    /// `list-panes` has listed it: the panes from there on move up one. A
    /// shape that moves panes is worked out from their places now, and one
    /// given the last place swapped the panes after it out of their order.
    pub(super) fn make_place(&mut self, wid: &WindowId, place: u32) {
        let (listed, _) = self.listed_and_keyboard(wid);
        for (at, pane) in (0u32..).zip(listed) {
            if let Some(p) = self.panes.get_mut(&PaneId::from_number(pane)) {
                p.index = at + u32::from(at >= place);
            }
        }
    }

    /// The commands that drop a pane where a client asks
    /// ([`LAYOUT_DROP_VERB`]). None when `verb` is another, or the pane's
    /// window is not arranged or has no such place.
    pub fn verb_commands(&mut self, verb: &str, args: &[&str]) -> Option<Vec<String>> {
        let (LAYOUT_DROP_VERB, [pane, place]) = (verb, args) else {
            return None;
        };
        let pane = PaneId::parse(pane).ok()?;
        let wid = self.panes.get(&pane)?.window_id.clone()?;
        let (arrangement, active) = self.arranged(&wid)?;
        let layout = &self.windows.get(&wid)?.layout;
        let landed = arrangement.land(layout, active, pane.number(), place.parse().ok()?)?;
        let row_move = RowMove::to(landed)?;
        let (listed, keyboard) = self.listed_and_keyboard(&wid);
        let commands = row_move_commands(wid.as_str(), &row_move, &listed, keyboard)?;
        self.landed(&wid, &row_move);
        Some(commands)
    }

    /// The window as a verb's commands leave it, which no notification says
    /// in time: its panes listed in the order the swaps put them (a
    /// `%layout-change` names cells, not list places), which the next verb
    /// swaps from; and its layout, which the list read behind the swaps
    /// would otherwise meet at the old one, the window arranged back into its
    /// old shape around panes already in their new places.
    ///
    /// The window is held as shifting until the verb's reply is in
    /// ([`Self::release_shifts`]): tmux 3.8 reports the layout after each
    /// command of the line, so the panes swapped in the old cells come in
    /// before the verb's own layout. A layout or a resize worked out from
    /// that would land after the verb's and put the old shape back.
    fn landed(&mut self, wid: &WindowId, row_move: &RowMove) {
        for (index, pane) in (0u32..).zip(&row_move.order) {
            if let Some(p) = self.panes.get_mut(&PaneId::from_number(*pane)) {
                p.index = index;
            }
        }
        self.layout_set(wid, &row_move.layout);
        self.shifting.insert(wid.clone(), None);
    }

    /// The windows a verb just reshaped, tagged with the reply id its line
    /// went out under.
    pub fn tag_shifts(&mut self, reply: u64) {
        for tag in self.shifting.values_mut().filter(|tag| tag.is_none()) {
            *tag = Some(reply);
        }
    }

    /// The windows `reply`'s line reshaped, no longer held, and the
    /// `select-layout`s that arrange any of them tmux left out of shape.
    pub fn release_shifts(&mut self, reply: u64) -> Vec<String> {
        let released: Vec<WindowId> = self
            .shifting
            .iter()
            .filter(|(_, tag)| **tag == Some(reply))
            .map(|(wid, _)| wid.clone())
            .collect();
        released
            .iter()
            .flat_map(|wid| {
                self.shifting.remove(wid);
                self.arrangement_commands(Some(wid))
            })
            .collect()
    }

    /// Whether a verb's line is still reshaping `wid`.
    pub fn is_shifting(&self, wid: &WindowId) -> bool {
        self.shifting.contains_key(wid)
    }
}

/// A pane's window, whether it has the keyboard, its id, and the window's
/// layout, last since tmux 3.8 prints one as JSON.
const MOVED_FORMAT: &str = "#{window_id} #{pane_active} #{pane_id} #{window_layout}";

fn select_layout(wid: &WindowId, shape: &RowMove) -> String {
    format!("select-layout -t {wid} '{}'", shape.layout)
}
