//! Windows kept in shape by a layout [`Arrangement`]: which one a window has
//! and the pane it is arranged around, the commands that arrange it, and the
//! window held still while a client's verb reshapes it (M15). What the shape
//! is belongs to the arrangement (`layout/arrange.rs`).

use super::*;
use crate::layout::{Arrangement, Reshape, RowMove, Scene, Shape};
use crate::{PaneId, WindowId, WindowType};

impl StateAggregator {
    /// The `select-layout` commands that keep arranged windows in shape:
    /// windows whose arrangement just dropped have it undone, and every
    /// arranged tab is arranged around its active pane. Idempotent — a window
    /// already in shape yields nothing, so the %layout-change our own command
    /// causes does not echo another. Zoomed windows are left alone until they
    /// unzoom, and a window a verb is reshaping until its reply is in.
    pub(super) fn collapsible_layout_commands(
        &mut self,
        only_window: Option<&WindowId>,
    ) -> Vec<String> {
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
                Some(Shape {
                    layout,
                    order: Some(order),
                }) => moved.push((wid.clone(), RowMove { layout, order })),
                Some(shape) => cmds.push(select_layout(wid, &shape)),
                None => {}
            }
        }
        for (wid, row_move) in moved {
            self.move_panes(&wid, &row_move);
        }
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
    fn move_panes(&mut self, wid: &WindowId, row_move: &RowMove) {
        let (listed, keyboard) = self.listed_and_keyboard(wid);
        let swaps =
            |keyboard| crate::layout::row_move_commands(wid.as_str(), row_move, &listed, keyboard);
        let Some(mut commands) = swaps(None) else {
            return;
        };
        if let Some(pane) = keyboard {
            let taken = format!(" -t %{pane}");
            if commands.iter().any(|c| c.ends_with(&taken)) {
                commands = swaps(keyboard).unwrap_or(commands);
            }
        }
        commands.push(format!("list-panes -t {wid} -F '{MOVED_FORMAT}'"));
        self.landed(wid, row_move);
        self.pane_moves.push(commands.join(" ; "));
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
    fn arranged(&self, wid: &WindowId) -> Option<(&'static dyn Arrangement, u32)> {
        let w = self.windows.get(wid)?;
        let arrangement = w.arrangement?;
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

    /// How many lines taller than the client `wid` is made; zero for a window
    /// that is not arranged, a zoomed one included, so zooming gives the
    /// window the client's size back.
    pub fn extra_rows(&self, wid: &WindowId) -> u32 {
        match (self.arranged(wid), self.windows.get(wid)) {
            (Some((arrangement, active)), Some(w)) => arrangement.extra_rows(&w.layout, active),
            _ => 0,
        }
    }

    fn shape(&self, wid: &WindowId, size: Option<(u32, u32)>) -> Option<Shape> {
        let (arrangement, active) = self.arranged(wid)?;
        arrangement.arrange(&self.windows.get(wid)?.layout, active, size)
    }

    /// The `select-layout` that arranges `wid` at `size`, the one a `resizew`
    /// is about to give it: sent right behind the resize, in the same batch,
    /// so tmux never shows the new size with the old shape. None when the
    /// shape moves panes, which the layout tmux reports for the resize asks
    /// for on its own.
    pub fn arrange_command(&self, wid: &WindowId, size: (u32, u32)) -> Option<String> {
        self.shape(wid, Some(size))
            .filter(|shape| shape.order.is_none())
            .map(|shape| select_layout(wid, &shape))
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

    /// The commands that do what `verb` asks of the window of its first
    /// argument, for a client `rows` tall when it is known. None when the
    /// verb is no arrangement's, or this state cannot make the move.
    pub fn verb_commands(
        &mut self,
        verb: &str,
        args: &[&str],
        rows: Option<u32>,
    ) -> Option<Vec<String>> {
        let arrangement = crate::layout::for_verb(verb)?;
        let pane = PaneId::parse(args.first()?).ok()?;
        let wid = self.panes.get(&pane)?.window_id.clone()?;
        let scene = Scene {
            layout: &self.windows.get(&wid)?.layout,
            active: self.arranged(&wid).map(|(_, active)| active),
            rows,
        };
        let reshape = arrangement.act(verb, args, &scene)?;
        let commands = self.reshape_commands(&wid, &reshape)?;
        self.landed(&wid, &reshape.row_move);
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
    /// command of the line, so the panes swapped in the old cells, then the
    /// old cells at the new size, come in before the verb's own layout. A
    /// layout or a resize worked out from either would land after the verb's
    /// and put the old shape back.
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
                self.collapsible_layout_commands(Some(wid))
            })
            .collect()
    }

    /// Whether a verb's line is still reshaping `wid`.
    pub fn is_shifting(&self, wid: &WindowId) -> bool {
        self.shifting.contains_key(wid)
    }

    /// A reshape's commands: the panes swapped into its order, the keyboard
    /// on its pane, the window resized to its size, then its layout.
    fn reshape_commands(&self, wid: &WindowId, reshape: &Reshape) -> Option<Vec<String>> {
        let (listed, keyboard) = self.listed_and_keyboard(wid);
        let mut commands = crate::layout::row_move_commands(
            wid.as_str(),
            &reshape.row_move,
            &listed,
            reshape.keyboard.or(keyboard),
        )?;
        let layout = commands.pop()?;
        if let Some(pane) = reshape.keyboard {
            let select = format!("select-pane -t %{pane}");
            if !commands.contains(&select) {
                commands.push(select);
            }
        }
        if let Some((cols, rows)) = reshape.size {
            commands.push(format!("resizew -t {wid} -x {cols} -y {rows}"));
        }
        commands.push(layout);
        Some(commands)
    }
}

/// A pane's window, whether it has the keyboard, its id, and the window's
/// layout, last since tmux 3.8 prints one as JSON.
const MOVED_FORMAT: &str = "#{window_id} #{pane_active} #{pane_id} #{window_layout}";

fn select_layout(wid: &WindowId, shape: &Shape) -> String {
    format!("select-layout -t {wid} '{}'", shape.layout)
}
