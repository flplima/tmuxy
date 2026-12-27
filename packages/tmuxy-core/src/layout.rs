//! tmux window layouts as a tree, and the arrangements that keep one in shape.
//!
//! The tree and the interface are the `tmuxy-layout` crate's, which a layout
//! plugin is written with. What reshapes a window as the focus moves is an
//! [`Arrangement`]: the monitor knows only that interface, `layout/stack.rs`
//! implements it here and a plugin's module does through `plugins/layouts.rs`.

use crate::ids::PaneId;

mod arrange;
pub use arrange::{row_move_commands, Layouts, RowMove, LAYOUT_DROP_VERB};
mod row_move;
pub use row_move::{move_first_level_row, slot_target};
mod stack;
pub use stack::{
    collapse_first_level, collapse_first_level_at, even_first_level, fold_extra_rows, Stack,
    FOLD_ROWS,
};
pub use tmuxy_layout::{checksum, serialize, Arrangement, Node};

/// A layout's shape without its sizes: which panes share which split. The
/// client reads it to know what a divider drag moves — tmux resizes along
/// the tree, so in an even 2×2 grid the panes a drag moves depend on whether
/// the root splits into columns or rows, which the geometry alone cannot
/// tell apart.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(untagged)]
pub enum PaneTree {
    Pane(PaneId),
    Split {
        /// Children stacked top to bottom (`[`), else side by side (`{`).
        vertical: bool,
        children: Vec<PaneTree>,
    },
}

impl From<&Node> for PaneTree {
    fn from(node: &Node) -> Self {
        match node {
            Node::Leaf { pane, .. } => PaneTree::Pane(PaneId::from_number(*pane)),
            Node::Split {
                vertical, children, ..
            } => PaneTree::Split {
                vertical: *vertical,
                children: children.iter().map(PaneTree::from).collect(),
            },
        }
    }
}

/// Parse a layout string, with or without its checksum prefix — or the JSON
/// form tmux 3.8 prints for `#{window_layout}` (see [`parse_json`]).
pub fn parse(layout: &str) -> Option<Node> {
    if layout.trim_start().starts_with('{') {
        return parse_json(layout);
    }
    tmuxy_layout::parse(layout)
}

/// The JSON layout tmux 3.8 prints for `#{window_layout}`:
/// `{"V":2,"L":cell}`, a cell being `{"t":"p"|"h"|"v","w","h","x","y",…}`
/// with `"I":"%N"` on a pane and `"c":[cells]` on a split (`"h"` side by
/// side, `"v"` stacked). `%layout-change` still carries the classic string,
/// and only 3.8 reads the JSON back — so it is turned into the classic tree,
/// which every supported tmux takes through `select-layout`.
pub fn parse_json(layout: &str) -> Option<Node> {
    let value: serde_json::Value = serde_json::from_str(layout).ok()?;
    json_cell(value.get("L")?)
}

fn json_cell(cell: &serde_json::Value) -> Option<Node> {
    let num = |key: &str| cell.get(key)?.as_u64().and_then(|n| u32::try_from(n).ok());
    let (w, h, x, y) = (num("w")?, num("h")?, num("x")?, num("y")?);
    match cell.get("t")?.as_str()? {
        "p" => {
            let pane = cell.get("I")?.as_str()?.strip_prefix('%')?.parse().ok()?;
            Some(Node::Leaf { w, h, x, y, pane })
        }
        kind @ ("h" | "v") => Some(Node::Split {
            w,
            h,
            x,
            y,
            vertical: kind == "v",
            children: cell
                .get("c")?
                .as_array()?
                .iter()
                .map(json_cell)
                .collect::<Option<Vec<_>>>()?,
        }),
        _ => None,
    }
}

pub fn first_level_heights(layout: &str) -> Option<Vec<u32>> {
    match parse(layout)? {
        Node::Split {
            vertical: true,
            children,
            ..
        } => Some(children.iter().map(Node::h).collect()),
        _ => None,
    }
}

/// The example a layout plugin is written from; its own tests run here.
#[cfg(test)]
#[path = "../../tmuxy-layout/examples/main_column.rs"]
pub(crate) mod main_column;
#[cfg(test)]
mod tests;
