//! Stacked Panes, the first [`Arrangement`].
//!
//! It acts on the FIRST level only: when the root is a vertical stack, every
//! first-level row except the one holding the active pane shrinks to its
//! minimum height (one row per pane, so the UI shows just the header), and
//! the active row takes the rest. Anything nested inside a row keeps its own
//! proportions, so navigating between nested panes never reshapes the window.
//! Turning the feature off evens the first-level rows out. Its drags are
//! `layout/row_move.rs` and `layout/stack_shift.rs`.

use super::{
    join_stack, leave_stack, move_first_level_row, parse, serialize, slot_target, Arrangement,
    Node, Reshape, Scene, Shape, Side, StackShift, STACK_JOIN_VERB, STACK_LEAVE_VERB,
    STACK_MOVE_VERB,
};
use crate::PaneId;

#[derive(Debug)]
pub struct Stack;

impl Arrangement for Stack {
    fn extra_rows(&self, layout: &str, active: u32) -> u32 {
        fold_extra_rows(layout, active)
    }

    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<Shape> {
        collapse_first_level_at(layout, active, size).map(|layout| Shape {
            layout,
            order: None,
        })
    }

    fn undo(&self, layout: &str) -> Option<String> {
        even_first_level(layout)
    }

    fn verbs(&self) -> &'static [&'static str] {
        &[STACK_MOVE_VERB, STACK_LEAVE_VERB, STACK_JOIN_VERB]
    }

    fn act(&self, verb: &str, args: &[&str], scene: &Scene) -> Option<Reshape> {
        let pane = |word: &str| PaneId::parse(word).ok().map(|id| id.number());
        match (verb, args) {
            (STACK_MOVE_VERB, [p, slot]) => move_row(scene, pane(p)?, slot.parse().ok()?),
            (STACK_LEAVE_VERB, [p, target, side]) => leave_stack(
                scene.layout,
                pane(p)?,
                pane(target)?,
                Side::parse(side)?,
                scene.active?,
                scene.rows,
            )
            .map(Reshape::from),
            (STACK_JOIN_VERB, [p, slot]) => join_stack(
                scene.layout,
                pane(p)?,
                slot.parse().ok()?,
                scene.active?,
                scene.rows,
            )
            .map(Reshape::from),
            _ => None,
        }
    }
}

impl From<StackShift> for Reshape {
    /// The keyboard is always said: the press that started the drag selected
    /// the dragged pane, and tmux may not have reported it yet.
    fn from(shift: StackShift) -> Self {
        Self {
            row_move: shift.row_move,
            size: shift.size,
            keyboard: Some(shift.active),
        }
    }
}

/// The row holding `pane` put before the row now at `slot`. The window keeps
/// its size, since as many rows stay folded, and the keyboard its pane.
fn move_row(scene: &Scene, pane: u32, slot: usize) -> Option<Reshape> {
    let Node::Split {
        vertical: true,
        children,
        ..
    } = parse(scene.layout)?
    else {
        return None;
    };
    let from = children.iter().position(|row| row.contains_pane(pane))?;
    let to = slot_target(from, slot.min(children.len()))?;
    Some(Reshape {
        row_move: move_first_level_row(scene.layout, from, to, scene.active)?,
        size: None,
        keyboard: None,
    })
}

/// tmuxy runs with `pane-border-status top`, so every pane has a status line
/// drawn on its top border. For all but the topmost row that line sits on the
/// separator the layout already reserves between rows. The top row has no
/// separator above it, so tmux takes the line out of the pane itself: asked
/// for one row there, the pane is left with nothing to show.
fn collapsed_height(index: usize, node: &Node) -> u32 {
    node.min_height() + u32::from(index == 0)
}

/// The layout with every first-level row but the one holding `active_pane`
/// collapsed to its minimum height. None when the root is not a vertical
/// stack, the active pane is not in it, the rows already have these heights,
/// or the window is too short to hold the collapsed rows.
pub fn collapse_first_level(layout: &str, active_pane: u32) -> Option<String> {
    collapse_first_level_at(layout, active_pane, None)
}

/// How many lines taller than the screen a stacked window is made, so the
/// open row keeps the screen's rows minus two whatever is folded: the UI
/// draws every folded row inside the same two rows (`domain/stackFold.ts`),
/// while tmux gives each folded row its own lines, its minimum height and
/// its header. Two lines for every folded row past the first; a folded row
/// that is itself rows over rows adds its own minimum less one. Zero when
/// the root is not a vertical stack or the active pane is not in it.
pub fn fold_extra_rows(layout: &str, active_pane: u32) -> u32 {
    let Some(Node::Split {
        vertical: true,
        children,
        ..
    }) = parse(layout)
    else {
        return 0;
    };
    let Some(active) = children.iter().position(|c| c.contains_pane(active_pane)) else {
        return 0;
    };
    // Each folded row's lines on screen in tmux: its minimum, and its header
    // (the separator above it, or the top row's own first line).
    let folded: u32 = children
        .iter()
        .enumerate()
        .filter(|(k, _)| *k != active)
        .map(|(_, c)| c.min_height() + 1)
        .sum();
    folded.saturating_sub(FOLD_ROWS)
}

/// The rows on screen every folded row of a stack shares (`FOLD_ROWS` in
/// `domain/stackFold.ts`).
pub const FOLD_ROWS: u32 = 2;

/// [`collapse_first_level`], for a window about to be resized to `size`
/// (cols, rows): the rows are fitted to that box, so a `select-layout` right
/// behind the `resizew` lands the collapsed shape at the new size. With a
/// size given, the layout is always returned, even when its rows already
/// have these heights at the old size.
pub fn collapse_first_level_at(
    layout: &str,
    active_pane: u32,
    size: Option<(u32, u32)>,
) -> Option<String> {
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
    if let Some((cols, rows)) = size {
        *w = cols;
        *h = rows;
    }
    let active = children.iter().position(|c| c.contains_pane(active_pane))?;
    let (w, h, x, y) = (*w, *h, *x, *y);
    let n = children.len() as u32;
    let collapsed: u32 = children
        .iter()
        .enumerate()
        .filter(|(k, _)| *k != active)
        .map(|(k, c)| collapsed_height(k, c))
        .sum();
    let expanded = h.checked_sub(n - 1)?.checked_sub(collapsed)?;
    if expanded < collapsed_height(active, &children[active]) {
        return None;
    }
    let targets: Vec<u32> = children
        .iter()
        .enumerate()
        .map(|(k, c)| {
            if k == active {
                expanded
            } else {
                collapsed_height(k, c)
            }
        })
        .collect();
    if size.is_none() && collapsed_in_shape(children, &targets, active) {
        return None;
    }
    let mut cy = y;
    for (child, size) in children.iter_mut().zip(targets) {
        child.fit(w, size, x, cy);
        cy += size + 1;
    }
    Some(serialize(&root))
}

/// Whether a collapsed stack already has the target heights.
///
/// Exact for the collapsed rows: they are one or two lines tall, so a line
/// out is the difference between a pane that shows a line of its content and
/// one that shows none. The expanded row is allowed a line either way —
/// whatever tmux adjusts lands there, and matching it exactly would re-send
/// the same request after every layout change it produced.
fn collapsed_in_shape(children: &[Node], targets: &[u32], active: usize) -> bool {
    children.iter().zip(targets).enumerate().all(|(k, (c, t))| {
        if k == active {
            c.h().abs_diff(*t) <= 1
        } else {
            c.h() == *t
        }
    })
}

/// Whether the rows already have (within one line of) the target heights.
/// Used for evening out, where every row is many lines tall and a line either
/// way is invisible — while an exact comparison would re-send the same
/// request after every layout change it produced.
fn in_shape(children: &[Node], targets: &[u32]) -> bool {
    children
        .iter()
        .zip(targets)
        .all(|(c, t)| c.h().abs_diff(*t) <= 1)
}

/// The layout with the first-level rows sharing the height evenly (the
/// remainder goes to the first rows, as tmux's own even-vertical does). None
/// when the root is not a vertical stack, the rows are already even, or a row
/// cannot fit its share.
pub fn even_first_level(layout: &str) -> Option<String> {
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
    let (w, h, x, y) = (*w, *h, *x, *y);
    let n = children.len() as u32;
    let avail = h.checked_sub(n - 1)?;
    let base = avail / n;
    let rem = avail % n;
    let targets: Vec<u32> = (0..n).map(|k| base + u32::from(k < rem)).collect();
    if children
        .iter()
        .zip(&targets)
        .any(|(c, t)| c.min_height() > *t)
    {
        return None;
    }
    if in_shape(children, &targets) {
        return None;
    }
    let mut cy = y;
    for (child, size) in children.iter_mut().zip(targets) {
        child.fit(w, size, x, cy);
        cy += size + 1;
    }
    Some(serialize(&root))
}
