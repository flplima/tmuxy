//! A stack's rows rearranged by a client's drag: a row moved among the
//! cards (`tmuxy-stack-move`), a folded row taken out beside the open pane
//! (`tmuxy-stack-leave`) and a pane of the open row folded in
//! (`tmuxy-stack-join`). Each is worked out from the window's layout here
//! (`layout::row_move`, `layout::stack_shift`) into the commands that make
//! it in one control-mode line (`MonitorCore::command`).

use super::*;
use crate::layout::{PaneTree, RowMove, Side, StackShift};
use crate::{PaneId, WindowId};

impl StateAggregator {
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

    /// The commands that move the row holding `pane` before the row now at
    /// `slot` among its window's first-level rows
    /// (`layout::move_first_level_row`): the panes swapped into the new
    /// order, the layout set, the keyboard back where it was. None when the
    /// pane, its window or the move is unknown, or it moves nothing.
    pub fn stack_move_commands(&mut self, pane: &PaneId, slot: usize) -> Option<Vec<String>> {
        let wid = self.panes.get(pane)?.window_id.clone()?;
        let w = self.windows.get(&wid)?;
        let Some(PaneTree::Split {
            vertical: true,
            children,
        }) = crate::layout::parse(&w.layout).map(|n| n.pane_tree())
        else {
            return None;
        };
        let from = children.iter().position(|row| tree_holds(row, pane))?;
        let to = crate::layout::slot_target(from, slot.min(children.len()))?;
        let active = self.stack_active_pane(&wid);
        let row_move = crate::layout::move_first_level_row(&w.layout, from, to, active)?;
        let (listed, keyboard) = self.listed_and_keyboard(&wid);
        let commands =
            crate::layout::row_move_commands(wid.as_str(), &row_move, &listed, keyboard)?;
        self.landed(&wid, &row_move);
        Some(commands)
    }

    /// The commands that take the folded row of `pane` out of its stack
    /// beside `target` on `side` (`layout::leave_stack`), for a client
    /// `rows` tall when it is known.
    pub fn stack_leave_commands(
        &mut self,
        pane: &PaneId,
        target: &PaneId,
        side: Side,
        rows: Option<u32>,
    ) -> Option<Vec<String>> {
        let wid = self.panes.get(pane)?.window_id.clone()?;
        let active = self.stack_active_pane(&wid)?;
        let layout = &self.windows.get(&wid)?.layout;
        let shift =
            crate::layout::leave_stack(layout, pane.number(), target.number(), side, active, rows)?;
        let commands = self.shift_commands(&wid, &shift)?;
        self.landed(&wid, &shift.row_move);
        Some(commands)
    }

    /// The commands that fold `pane` of the open row into its stack before
    /// the row now at `slot` (`layout::join_stack`).
    pub fn stack_join_commands(
        &mut self,
        pane: &PaneId,
        slot: usize,
        rows: Option<u32>,
    ) -> Option<Vec<String>> {
        let wid = self.panes.get(pane)?.window_id.clone()?;
        let active = self.stack_active_pane(&wid)?;
        let layout = &self.windows.get(&wid)?.layout;
        let shift = crate::layout::join_stack(layout, pane.number(), slot, active, rows)?;
        let commands = self.shift_commands(&wid, &shift)?;
        self.landed(&wid, &shift.row_move);
        Some(commands)
    }

    /// The window as a verb's commands leave it, which no notification says
    /// in time: its panes listed in the order the swaps put them (a
    /// `%layout-change` names cells, not list places), which the next verb
    /// swaps from; and its layout, which the list read behind the swaps
    /// would otherwise meet at the old one, a stack folded back into its old
    /// rows to fit panes already in their new ones.
    ///
    /// The window is held as shifting until the verb's reply is in
    /// ([`Self::release_shifts`]): tmux 3.8 reports the layout after each
    /// command of the line, so the panes swapped in the old rows, then the
    /// old rows at the new height, come in before the verb's own layout. A
    /// fold or a resize worked out from either would land after the verb's
    /// layout and put the old rows back.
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
    /// `select-layout`s that fold any of them tmux left out of shape.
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

    /// Whether a stack verb's line is still reshaping `wid`.
    pub fn is_shifting(&self, wid: &WindowId) -> bool {
        self.shifting.contains_key(wid)
    }

    /// A shift's commands: the panes swapped into its order, the keyboard
    /// on its pane, the window resized to its height, then its layout. The
    /// keyboard is always sent: the press that started the drag selected the
    /// dragged pane, and tmux may not have said so yet.
    fn shift_commands(&self, wid: &WindowId, shift: &StackShift) -> Option<Vec<String>> {
        let (listed, _) = self.listed_and_keyboard(wid);
        let mut commands = crate::layout::row_move_commands(
            wid.as_str(),
            &shift.row_move,
            &listed,
            Some(shift.active),
        )?;
        let layout = commands.pop()?;
        let select = format!("select-pane -t %{}", shift.active);
        if !commands.contains(&select) {
            commands.push(select);
        }
        if let Some((cols, rows)) = shift.size {
            commands.push(format!("resizew -t {wid} -x {cols} -y {rows}"));
        }
        commands.push(layout);
        Some(commands)
    }
}

fn tree_holds(tree: &PaneTree, pane: &PaneId) -> bool {
    match tree {
        PaneTree::Pane(id) => id == pane,
        PaneTree::Split { children, .. } => children.iter().any(|c| tree_holds(c, pane)),
    }
}
