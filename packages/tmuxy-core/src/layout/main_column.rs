//! One main pane and a column beside it: the pane in focus is the main one,
//! and the rest are stacked on its right. Asked for by the tag's value
//! ([`MAIN_COLUMN`]) and in no menu.
//!
//! Unlike the stack it moves panes: focusing one of the column trades its
//! place with the main pane's. The sizes a person dragged are kept, since
//! only a window that is not one pane beside a column is laid out anew.

use super::arrange::leaves;
use super::{parse, serialize, Arrangement, Node, Shape};

/// The value of `@tmuxy-collapsible` that asks for this layout.
pub const MAIN_COLUMN: &str = "main-column";

/// The main pane's share of the width when the window is laid out anew.
const MAIN_PERCENT: u32 = 60;

#[derive(Debug)]
pub struct MainColumn;

impl Arrangement for MainColumn {
    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<Shape> {
        let mut root = parse(layout)?;
        let mut listed = Vec::new();
        leaves(&root, &mut listed);
        let from = listed.iter().position(|pane| *pane == active)?;
        let (cols, rows) = size.unwrap_or((root.w(), root.h()));
        let mut order = listed.clone();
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
        Some(Shape {
            layout: serialize(&root),
            order: (order != listed).then_some(order),
        })
    }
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
mod tests;
