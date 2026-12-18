//! A row leaving a stack for a split beside the open pane, and a pane of
//! the open row joining the stack as a folded row of its own: what a Shift
//! drag of a card onto the open row, and of a pane into the fold area, does
//! (`machines/drag/stackShift.ts` in the UI).
//!
//! tmux's `join-pane` would make either move, but tmux then reports the
//! window between its own relayout and the stack's fold, and the window's
//! height (`fold_extra_rows`) changes with the number of folded rows. So the
//! move rewrites the layout instead, as a row move does (`row_move`): the
//! pane taken out of its place, put in the new one, the stack folded around
//! the keyboard's pane at the window's new height, and sent back in one
//! control-mode line with the `resizew` that gives the window that height.

use super::{collapse_first_level_at, fold_extra_rows, parse, serialize, Node, RowMove};

/// What a client sends to take a folded row out of a stack beside a pane of
/// the open row: `tmuxy-stack-leave <pane> <target> <side>`, `<side>` one of
/// `left`, `right`, `up`, `down`. The monitor rewrites it; tmux has no such
/// command.
pub const STACK_LEAVE_VERB: &str = "tmuxy-stack-leave";

/// What a client sends to fold a pane of the open row into the stack as a
/// row of its own: `tmuxy-stack-join <pane> <slot>`, put before the row now
/// at `<slot>` (the number of rows, for after the last).
pub const STACK_JOIN_VERB: &str = "tmuxy-stack-join";

/// The side of the target a leaving row takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
    Up,
    Down,
}

impl Side {
    pub fn parse(word: &str) -> Option<Self> {
        match word {
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            "up" => Some(Self::Up),
            "down" => Some(Self::Down),
            _ => None,
        }
    }

    fn vertical(self) -> bool {
        matches!(self, Self::Up | Self::Down)
    }

    fn before(self) -> bool {
        matches!(self, Self::Left | Self::Up)
    }
}

/// A shift worked out: the layout and its panes' order, the window's new
/// size when the client's rows are known, and the pane the keyboard ends on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StackShift {
    pub row_move: RowMove,
    pub size: Option<(u32, u32)>,
    pub active: u32,
}

fn leaf(pane: u32) -> Node {
    Node::Leaf {
        w: 1,
        h: 1,
        x: 0,
        y: 0,
        pane,
    }
}

fn first_leaf(node: &Node) -> u32 {
    match node {
        Node::Leaf { pane, .. } => *pane,
        Node::Split { children, .. } => first_leaf(&children[0]),
    }
}

fn set_size(node: &mut Node, nw: u32, nh: u32) {
    match node {
        Node::Leaf { w, h, .. } | Node::Split { w, h, .. } => {
            *w = nw;
            *h = nh;
        }
    }
}

/// Takes the leaf `pane` out of `node`, below the root: the cell beside it
/// takes its room, and a split left with one cell becomes that cell.
fn remove_leaf(node: &mut Node, pane: u32) -> bool {
    let Node::Split {
        w,
        h,
        x,
        y,
        vertical,
        children,
    } = node
    else {
        return false;
    };
    if let Some(i) = children
        .iter()
        .position(|c| matches!(c, Node::Leaf { pane: p, .. } if *p == pane))
    {
        let gone = children.remove(i);
        let taker = &mut children[i.saturating_sub(1)];
        let (tw, th) = (taker.w(), taker.h());
        if *vertical {
            set_size(taker, tw, th + gone.h() + 1);
        } else {
            set_size(taker, tw + gone.w() + 1, th);
        }
        if children.len() == 1 {
            let mut only = children.remove(0);
            set_size(&mut only, *w, *h);
            let (cw, ch, cx, cy) = (*w, *h, *x, *y);
            only.fit(cw, ch, cx, cy);
            *node = only;
        }
        return true;
    }
    children.iter_mut().any(|c| remove_leaf(c, pane))
}

/// Puts the leaf `pane` beside the leaf `target` on `side`, halving its cell.
/// A root that is `target` alone (a two-row stack once its folded row left)
/// becomes a split of it first.
fn insert_beside(node: &mut Node, target: u32, pane: u32, side: Side) -> bool {
    if let Node::Leaf {
        w,
        h,
        x,
        y,
        pane: p,
    } = *node
    {
        if p == target {
            *node = Node::Split {
                w,
                h,
                x,
                y,
                vertical: side.vertical(),
                children: vec![node.clone()],
            };
        }
    }
    let Node::Split {
        vertical, children, ..
    } = node
    else {
        return false;
    };
    let Some(i) = children
        .iter()
        .position(|c| matches!(c, Node::Leaf { pane: p, .. } if *p == target))
    else {
        return children
            .iter_mut()
            .any(|c| insert_beside(c, target, pane, side));
    };
    let (tw, th) = (children[i].w(), children[i].h());
    let along = if side.vertical() { th } else { tw };
    let given = along.saturating_sub(1) / 2;
    let kept = along.saturating_sub(1) - given;
    let (mut new, mut old) = (leaf(pane), children[i].clone());
    if side.vertical() {
        set_size(&mut new, tw, given);
        set_size(&mut old, tw, kept);
    } else {
        set_size(&mut new, given, th);
        set_size(&mut old, kept, th);
    }
    let pair = if side.before() {
        [new, old]
    } else {
        [old, new]
    };
    if *vertical == side.vertical() {
        children.splice(i..=i, pair);
    } else {
        children[i] = Node::Split {
            w: tw,
            h: th,
            x: 0,
            y: 0,
            vertical: side.vertical(),
            children: pair.into(),
        };
    }
    true
}

/// The stack's first-level rows, and the stack's width.
fn rows_of(root: &mut Node) -> Option<(&mut Vec<Node>, u32)> {
    match root {
        Node::Split {
            w,
            vertical: true,
            children,
            ..
        } => Some((children, *w)),
        _ => None,
    }
}

/// The rewritten tree fitted to its box and folded around `active`, at the
/// window height that keeps the open row the client's rows less two.
fn folded(mut root: Node, active: u32, rows: Option<u32>) -> Option<StackShift> {
    let (w, h, x, y) = (root.w(), root.h(), 0, 0);
    root.fit(w, h, x, y);
    let fitted = serialize(&root);
    let size = rows.map(|r| (w, r + fold_extra_rows(&fitted, active)));
    let layout = collapse_first_level_at(&fitted, active, size).unwrap_or_else(|| {
        // No stack left to fold (one row), or already in shape: as it is, at the size.
        if let Some((sw, sh)) = size {
            root.fit(sw, sh, x, y);
        }
        serialize(&root)
    });
    let mut order = Vec::new();
    super::row_move::leaves(&parse(&layout)?, &mut order);
    Some(StackShift {
        row_move: RowMove { layout, order },
        size,
        active,
    })
}

/// The folded row of `pane` (a row of that pane alone) taken out of the
/// stack and put beside `target`, a pane of the open row, on `side`. None
/// when the root is not rows, the pane is not a row of its own, or the
/// target is not in the row the keyboard keeps open.
pub fn leave_stack(
    layout: &str,
    pane: u32,
    target: u32,
    side: Side,
    active: u32,
    rows: Option<u32>,
) -> Option<StackShift> {
    let mut root = parse(layout)?;
    let (children, _) = rows_of(&mut root)?;
    let from = children
        .iter()
        .position(|c| matches!(c, Node::Leaf { pane: p, .. } if *p == pane))?;
    let open = children.iter().position(|c| c.contains_pane(active))?;
    if from == open || !children[open].contains_pane(target) || pane == target {
        return None;
    }
    if !remove_leaf(&mut root, pane) || !insert_beside(&mut root, target, pane, side) {
        return None;
    }
    folded(root, active, rows)
}

/// `pane`, one of several in the open row, folded into the stack as a row of
/// its own before the row now at `slot`. The keyboard stays where it is, or,
/// when it was on `pane`, goes to the row's first pane left. None when the
/// root is not rows or `pane` is not in the open row with another.
pub fn join_stack(
    layout: &str,
    pane: u32,
    slot: usize,
    active: u32,
    rows: Option<u32>,
) -> Option<StackShift> {
    let mut root = parse(layout)?;
    let (children, w) = rows_of(&mut root)?;
    let open = children.iter().position(|c| c.contains_pane(active))?;
    if slot > children.len()
        || !matches!(&children[open], Node::Split { children: inner, .. } if inner.iter().any(|c| c.contains_pane(pane)))
    {
        return None;
    }
    if !remove_leaf(&mut children[open], pane) {
        return None;
    }
    let keyboard = if active == pane {
        first_leaf(&children[open])
    } else {
        active
    };
    let mut row = leaf(pane);
    set_size(&mut row, w, 1);
    children.insert(slot, row);
    folded(root, keyboard, rows)
}

#[cfg(test)]
mod tests;
