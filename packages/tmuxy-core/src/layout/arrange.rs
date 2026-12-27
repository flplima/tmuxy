//! The seam between the monitor and whatever keeps a window's panes in shape.
//!
//! An [`Arrangement`] is pure: it is given a window's layout and answers with
//! another one. The monitor decides when to ask (every focus, layout, tag and
//! size change), sends the answer in the same batch as the `resizew`, and
//! holds the window still while a verb's line reshapes it (M15).

use super::{MainColumn, Node, Stack, MAIN_COLUMN};

/// What an arrangement is told about a window when a verb acts on it.
#[derive(Debug, Clone, Copy)]
pub struct Scene<'a> {
    pub layout: &'a str,
    /// The pane the window is arranged around; None when it is not arranged
    /// now (untagged, zoomed, not a tab).
    pub active: Option<u32>,
    /// The client's rows, when a client has said its size.
    pub rows: Option<u32>,
}

/// A window in shape.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shape {
    pub layout: String,
    /// The panes in the layout's order, when the shape moves any: tmux gives
    /// a layout's cells to the panes in the order it lists them, so they are
    /// swapped into it. None leaves each where it is.
    pub order: Option<Vec<u32>>,
}

/// A layout to set, and the panes in its order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowMove {
    pub layout: String,
    pub order: Vec<u32>,
}

/// What a verb does to its window, landed whole in one control-mode line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reshape {
    pub row_move: RowMove,
    /// The window's new size; None leaves it.
    pub size: Option<(u32, u32)>,
    /// The pane the keyboard ends on; None leaves it where it is.
    pub keyboard: Option<u32>,
}

/// Keeps a window's panes in shape around the active one. Only
/// [`Arrangement::arrange`] has to be said.
pub trait Arrangement: std::fmt::Debug + Sync {
    /// How many lines taller than the client the window is made.
    fn extra_rows(&self, _layout: &str, _active: u32) -> u32 {
        0
    }

    /// The layout in shape around `active`; None when it already is, or
    /// cannot be. With `size`, the box a `resizew` is about to give the
    /// window, the answer is fitted to it and given even when the shape is
    /// already right. Without it the answer must settle: arranging an
    /// arranged layout gives None, or each `%layout-change` echoes another.
    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<Shape>;

    /// The layout the window is left with once it is no longer arranged;
    /// None leaves it as it is.
    fn undo(&self, _layout: &str) -> Option<String> {
        None
    }

    /// The commands of its own a client may send, which tmux does not have.
    /// The first argument of each is a pane of the window it acts on.
    fn verbs(&self) -> &'static [&'static str] {
        &[]
    }

    /// What `verb` does to the window; None when it cannot be done, and tmux
    /// then refuses the verb as an unknown command.
    fn act(&self, _verb: &str, _args: &[&str], _scene: &Scene) -> Option<Reshape> {
        None
    }
}

/// Every arrangement, by the value of `@tmuxy-collapsible` that asks for it.
const ALL: [(&str, &dyn Arrangement); 2] = [("1", &Stack), (MAIN_COLUMN, &MainColumn)];

/// The arrangement a window's tag asks for.
pub fn for_tag(value: &str) -> Option<&'static dyn Arrangement> {
    ALL.into_iter().find(|(tag, _)| *tag == value).map(|a| a.1)
}

/// The arrangement `verb` belongs to.
pub fn for_verb(verb: &str) -> Option<&'static dyn Arrangement> {
    ALL.into_iter()
        .map(|(_, arrangement)| arrangement)
        .find(|a| a.verbs().contains(&verb))
}

pub(super) fn leaves(node: &Node, out: &mut Vec<u32>) {
    match node {
        Node::Leaf { pane, .. } => out.push(*pane),
        Node::Split { children, .. } => children.iter().for_each(|c| leaves(c, out)),
    }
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
