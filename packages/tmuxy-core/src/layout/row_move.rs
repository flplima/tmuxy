//! Moving a stack's first-level row to another place among the rows: what
//! a card dragged in the fold area does (`machines/drag/stackDrop.ts` in the
//! UI). tmux has no command that moves a row, and `join-pane` moves one pane,
//! never a row of two side by side. So the move rewrites the layout: the
//! rows reordered, each keeping its height and everything inside it, and
//! sent back with `select-layout`.
//!
//! `select-layout` fills the layout's cells with the window's panes in the
//! order tmux lists them (`#{pane_index}`), whatever pane numbers the string
//! names. So the panes are first swapped into the new order (`swap-pane`),
//! then the layout set, then the keyboard given back to the pane that had
//! it: one control-mode line, which tmux runs before it reports a layout, so
//! no client ever draws the row split or the panes in each other's cells.

use super::{collapse_first_level, parse, serialize, Node};

/// What a client sends to move a stack's row: `tmuxy-stack-move <pane>
/// <slot>`, the row holding `<pane>` put before the row now at `<slot>`
/// (the number of rows, for after the last). The monitor rewrites it into
/// tmux's commands (`MonitorCore::command`); tmux has no such command.
pub const STACK_MOVE_VERB: &str = "tmuxy-stack-move";

/// A move worked out: the layout to set, and the panes in its order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowMove {
    pub layout: String,
    pub order: Vec<u32>,
}

pub(super) fn leaves(node: &Node, out: &mut Vec<u32>) {
    match node {
        Node::Leaf { pane, .. } => out.push(*pane),
        Node::Split { children, .. } => children.iter().for_each(|c| leaves(c, out)),
    }
}

/// Where the row at `from` lands when put before the row now at `slot`;
/// None when that is where it already is.
pub fn slot_target(from: usize, slot: usize) -> Option<usize> {
    let to = if slot > from { slot - 1 } else { slot };
    (to != from).then_some(to)
}

/// The layout with its first-level row `from` moved to index `to`, every
/// row keeping its height and its inside, then folded again around
/// `active_pane` when the window is a stack (the top row's header is its
/// own first line, so the row that comes to the top takes one line more).
/// None when the root is not rows or an index is out of them.
pub fn move_first_level_row(
    layout: &str,
    from: usize,
    to: usize,
    active_pane: Option<u32>,
) -> Option<RowMove> {
    let mut root = parse(layout)?;
    let Node::Split {
        w,
        x,
        y,
        vertical: true,
        children,
        ..
    } = &mut root
    else {
        return None;
    };
    if from >= children.len() || to >= children.len() || from == to {
        return None;
    }
    let row = children.remove(from);
    children.insert(to, row);
    let (w, x) = (*w, *x);
    let mut cy = *y;
    for child in children.iter_mut() {
        let h = child.h();
        child.fit(w, h, x, cy);
        cy += h + 1;
    }
    let moved = serialize(&root);
    let layout = active_pane
        .and_then(|active| collapse_first_level(&moved, active))
        .unwrap_or(moved);
    let mut order = Vec::new();
    leaves(&parse(&layout)?, &mut order);
    Some(RowMove { layout, order })
}

/// The commands that put `window`'s panes, listed now in `listed` order,
/// into the move's order, set its layout and give the keyboard back to
/// `active`. None when the panes listed are not the layout's.
pub fn row_move_commands(
    window: &str,
    row_move: &RowMove,
    listed: &[u32],
    active: Option<u32>,
) -> Option<Vec<String>> {
    let mut now = listed.to_vec();
    let mut sorted = now.clone();
    sorted.sort_unstable();
    let mut wanted = row_move.order.clone();
    wanted.sort_unstable();
    if sorted != wanted {
        return None;
    }
    let mut commands = Vec::new();
    for (i, pane) in row_move.order.iter().enumerate() {
        if now[i] == *pane {
            continue;
        }
        let j = now.iter().position(|p| p == pane)?;
        commands.push(format!("swap-pane -d -s %{pane} -t %{}", now[i]));
        now.swap(i, j);
    }
    if let Some(active) = active.filter(|_| !commands.is_empty()) {
        commands.push(format!("select-pane -t %{active}"));
    }
    commands.push(format!("select-layout -t {window} '{}'", row_move.layout));
    Some(commands)
}

#[cfg(test)]
mod tests;
