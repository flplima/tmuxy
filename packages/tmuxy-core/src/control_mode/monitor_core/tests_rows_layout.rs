//! The arrangement the tests of a plugin's layout are run with
//! (`tests_rows.rs`).

use crate::layout::{parse, serialize, Arrangement, Layouts, Node};

/// The value of `@tmuxy-layout` that asks for [`Rows`].
pub(super) const ROWS_LAYOUT: &str = "test.rows";

/// Every first-level row but the one holding the active pane folded to its
/// minimum (the top row one line more, for the header tmux draws in it), the
/// open row taking the rest; the window made taller by what the folded rows
/// take past two lines. Undone, the rows share the height evenly. A drop puts
/// the dropped pane's row before the row at the place. Drawn in shape, the
/// panes not open are cards.
#[derive(Debug)]
pub(super) struct Rows;

/// The root of `layout`, when it is rows.
fn rows_root(layout: &str) -> Option<Node> {
    let root = parse(layout)?;
    matches!(root, Node::Split { vertical: true, .. }).then_some(root)
}

fn rows_of(root: &Node) -> &[Node] {
    match root {
        Node::Split { children, .. } => children,
        Node::Leaf { .. } => &[],
    }
}

fn folded_height(k: usize, row: &Node) -> u32 {
    row.min_height() + u32::from(k == 0)
}

/// `root` with its rows `heights` tall, in a box of `size` when one is given.
fn with_heights(mut root: Node, heights: &[u32], size: Option<(u32, u32)>) -> Option<String> {
    let Node::Split {
        w,
        h,
        x,
        y,
        children,
        ..
    } = &mut root
    else {
        return None;
    };
    if let Some((cols, rows)) = size {
        (*w, *h) = (cols, rows);
    }
    let mut cy = *y;
    for (row, height) in children.iter_mut().zip(heights) {
        row.fit(*w, *height, *x, cy);
        cy += height + 1;
    }
    Some(serialize(&root))
}

impl Arrangement for Rows {
    fn extra_rows(&self, layout: &str, active: u32) -> u32 {
        let Some(root) = rows_root(layout) else {
            return 0;
        };
        let rows = rows_of(&root);
        let Some(open) = rows.iter().position(|row| row.contains_pane(active)) else {
            return 0;
        };
        let folded: u32 = (rows.iter().enumerate())
            .filter(|(k, _)| *k != open)
            .map(|(_, row)| row.min_height() + 1)
            .sum();
        folded.saturating_sub(2)
    }

    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<String> {
        let root = rows_root(layout)?;
        let rows = rows_of(&root);
        let open = rows.iter().position(|row| row.contains_pane(active))?;
        let total = size.map_or(root.h(), |(_, rows)| rows);
        let folded: u32 = (rows.iter().enumerate())
            .filter(|(k, _)| *k != open)
            .map(|(k, row)| folded_height(k, row))
            .sum();
        let n = rows.len() as u32;
        let open_height = total.checked_sub(n - 1)?.checked_sub(folded)?;
        let heights: Vec<u32> = (rows.iter().enumerate())
            .map(|(k, row)| {
                if k == open {
                    open_height
                } else {
                    folded_height(k, row)
                }
            })
            .collect();
        // The open row is allowed a line either way: tmux puts what it
        // adjusts there.
        let in_shape = rows.iter().zip(&heights).enumerate().all(|(k, (row, h))| {
            if k == open {
                row.h().abs_diff(*h) <= 1
            } else {
                row.h() == *h
            }
        });
        if size.is_none() && in_shape {
            return None;
        }
        with_heights(root, &heights, size)
    }

    fn undo(&self, layout: &str) -> Option<String> {
        let root = rows_root(layout)?;
        let rows = rows_of(&root);
        let n = rows.len() as u32;
        let room = root.h().checked_sub(n - 1)?;
        let heights: Vec<u32> = (0..n).map(|k| room / n + u32::from(k < room % n)).collect();
        if rows
            .iter()
            .zip(&heights)
            .all(|(row, h)| row.h().abs_diff(*h) <= 1)
        {
            return None;
        }
        with_heights(root, &heights, None)
    }

    fn land(&self, layout: &str, active: u32, pane: u32, place: usize) -> Option<String> {
        let mut root = rows_root(layout)?;
        let Node::Split { children, .. } = &mut root else {
            return None;
        };
        let from = children.iter().position(|row| row.contains_pane(pane))?;
        let place = place.min(children.len());
        let to = if place > from { place - 1 } else { place };
        if to == from {
            return None;
        }
        let row = children.remove(from);
        children.insert(to, row);
        let heights: Vec<u32> = children.iter().map(Node::h).collect();
        let moved = with_heights(root, &heights, None)?;
        self.arrange(&moved, active, None).or(Some(moved))
    }

    fn draw(&self, layout: &str, active: u32) -> Option<tmuxy_layout::Drawing> {
        if self.arrange(layout, active, None).is_some() {
            return None;
        }
        let card = |pane: u32| tmuxy_layout::Look {
            card: pane != active,
            ..Default::default()
        };
        let panes = parse(layout)?.panes();
        Some(tmuxy_layout::Drawing {
            looks: panes.into_iter().map(|p| (p, card(p))).collect(),
            ..Default::default()
        })
    }
}

pub(super) fn rows_layouts() -> Layouts {
    let mut layouts = Layouts::default();
    layouts.insert(ROWS_LAYOUT.to_string(), std::sync::Arc::new(Rows));
    layouts
}
