//! One main pane and a column beside it: the pane in focus is the main one,
//! and the rest are stacked on its right.
//!
//! The column's panes are drawn fainter, and one of them dragged goes between
//! two others.
//!
//! It moves panes: focusing one of the column trades its
//! place with the main pane's. The sizes a person dragged are kept, since
//! only a window that is not one pane beside a column is laid out anew.

use tmuxy_layout::{
    export_layout, parse, serialize, Arrangement, Cells, Drag, Drawing, Edge, Look, Node, Slot,
};

export_layout!(MainColumn);

/// The main pane's share of the width when the window is laid out anew.
const MAIN_PERCENT: u32 = 60;

/// How strongly a pane of the column is drawn.
const COLUMN_OPACITY: f64 = 0.8;

#[derive(Debug)]
pub struct MainColumn;

impl Arrangement for MainColumn {
    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<String> {
        let mut root = parse(layout)?;
        let listed = root.panes();
        let from = listed.iter().position(|pane| *pane == active)?;
        let (cols, rows) = size.unwrap_or((root.w(), root.h()));
        let mut order = listed;
        if has_main_and_column(&root) {
            if from == 0 && size.is_none() {
                return None;
            }
            order.swap(0, from);
            root.fit(cols, rows, 0, 0);
            rename(&mut root, &mut order.iter().copied());
        } else {
            order[..=from].rotate_right(1);
            root = laid_out(&order, cols, rows)?;
        }
        Some(serialize(&root))
    }

    /// A slot over the upper half of each pane of the column, before it, and
    /// one over the lower half of the last, after it. The others' lower
    /// halves belong to the next one's slot.
    fn draw(&self, layout: &str, _active: u32) -> Option<Drawing> {
        let root = parse(layout)?;
        let column = column_of(&root)?;
        let faint = Look {
            opacity: Some(COLUMN_OPACITY),
            ..Look::default()
        };
        let looks = column.iter().map(|(pane, _)| (*pane, faint.clone()));
        let middle = |cells: &Cells| cells.y + cells.height / 2.0;
        let mut slots = Vec::new();
        let mut from = column.first()?.1.y;
        for (place, (pane, cells)) in (0u32..).zip(&column) {
            let height = middle(cells) - from;
            slots.push(slot(
                place,
                *pane,
                Edge::Top,
                Cells {
                    y: from,
                    height,
                    ..*cells
                },
            ));
            from = middle(cells);
        }
        let (last, cells) = column.last()?;
        let height = cells.y + cells.height - from;
        let end = u32::try_from(column.len()).ok()?;
        slots.push(slot(
            end,
            *last,
            Edge::Bottom,
            Cells {
                y: from,
                height,
                ..*cells
            },
        ));
        let drags = (0u32..).zip(&column).map(|(at, (pane, _))| Drag {
            panes: vec![*pane],
            not: vec![at, at + 1],
        });
        Some(Drawing {
            looks: looks.collect(),
            drags: drags.collect(),
            slots,
            ..Drawing::default()
        })
    }

    /// A pane of the column put before the one now at `place`, every cell
    /// where it was.
    fn land(&self, layout: &str, _active: u32, pane: u32, place: usize) -> Option<String> {
        let mut root = parse(layout)?;
        let column = column_of(&root)?;
        let from = column.iter().position(|(p, _)| *p == pane)?;
        let to = if place > from { place - 1 } else { place };
        if to == from || to >= column.len() {
            return None;
        }
        // The first is the main pane, which stays.
        let mut order = root.panes();
        let moved = order.remove(from + 1);
        order.insert(to + 1, moved);
        rename(&mut root, &mut order.into_iter());
        Some(serialize(&root))
    }
}

fn slot(place: u32, pane: u32, edge: Edge, over: Cells) -> Slot {
    Slot {
        place,
        over,
        along: vec![pane],
        edge,
    }
}

/// The column's panes, top to bottom, and the cells each is drawn on, its
/// header included. None when the window is not one pane beside a column.
fn column_of(root: &Node) -> Option<Vec<(u32, Cells)>> {
    if !has_main_and_column(root) {
        return None;
    }
    let Node::Split { children, .. } = root else {
        return None;
    };
    let rows = match children.get(1)? {
        Node::Split { children, .. } => children.as_slice(),
        leaf => std::slice::from_ref(leaf),
    };
    let drawn = |row: &Node| match row {
        Node::Leaf { w, h, x, y, pane } => {
            // The header is on the border above, or a top pane's own first row.
            let top = y.saturating_sub(1);
            let cells = Cells {
                x: f64::from(*x),
                y: f64::from(top),
                width: f64::from(*w),
                height: f64::from(y + h - top),
            };
            Some((*pane, cells))
        }
        Node::Split { .. } => None,
    };
    rows.iter().map(drawn).collect()
}

/// Whether the window is one pane on the left and one column of panes.
fn has_main_and_column(root: &Node) -> bool {
    let is_leaf = |node: &Node| matches!(node, Node::Leaf { .. });
    let Node::Split {
        vertical: false,
        children,
        ..
    } = root
    else {
        return false;
    };
    match children.as_slice() {
        [main, column] if is_leaf(main) => match column {
            Node::Leaf { .. } => true,
            Node::Split {
                vertical, children, ..
            } => *vertical && children.iter().all(is_leaf),
        },
        _ => false,
    }
}

/// The cells, left to right and top to bottom, given to `panes` in order.
fn rename(node: &mut Node, panes: &mut impl Iterator<Item = u32>) {
    match node {
        Node::Leaf { pane, .. } => {
            if let Some(next) = panes.next() {
                *pane = next;
            }
        }
        Node::Split { children, .. } => children.iter_mut().for_each(|c| rename(c, panes)),
    }
}

/// The first of `order` as the main pane and the others as even rows beside
/// it. None for a single pane, or a window too small to show them all: each
/// row needs a line under its header.
fn laid_out(order: &[u32], cols: u32, rows: u32) -> Option<Node> {
    let (main, column) = order.split_first()?;
    let count = u32::try_from(column.len()).ok().filter(|n| *n > 0)?;
    if rows < 2 * count || cols < 3 {
        return None;
    }
    let main_cols = ((cols - 1) * MAIN_PERCENT / 100).max(1);
    let leaf = |pane: u32, w: u32, h: u32, x: u32, y: u32| Node::Leaf { w, h, x, y, pane };
    let (w, x) = (cols - 1 - main_cols, main_cols + 1);
    let free = rows - (count - 1);
    let mut y = 0;
    let mut cells: Vec<Node> = (0..count)
        .zip(column)
        .map(|(k, pane)| {
            let h = free / count + u32::from(k < free % count);
            let cell = leaf(*pane, w, h, x, y);
            y += h + 1;
            cell
        })
        .collect();
    let beside = if count == 1 {
        cells.remove(0)
    } else {
        Node::Split {
            w,
            h: rows,
            x,
            y: 0,
            vertical: true,
            children: cells,
        }
    };
    Some(Node::Split {
        w: cols,
        h: rows,
        x: 0,
        y: 0,
        vertical: false,
        children: vec![leaf(*main, main_cols, rows, 0, 0), beside],
    })
}

#[cfg(test)]
#[path = "main_column/tests.rs"]
mod tests;
