//! The seam between the monitor and whatever keeps a window's panes in shape.
//!
//! An [`Arrangement`] is pure: it is given a window's layout and answers with
//! another one. The monitor decides when to ask (every focus, layout, tag and
//! size change), sends the answer in the same batch as the `resizew`, and
//! holds the window still while a drop's line reshapes it (M15).

use std::collections::HashMap;
use std::sync::Arc;

use super::{parse, Arrangement, Stack};

/// What a client sends to drop a pane where its window's arrangement has a
/// place for it: `tmuxy-layout-drop <pane> <place>`, `<place>` a number that
/// means what the arrangement says. The monitor rewrites it into tmux's
/// commands (`MonitorCore::command`); tmux has no such command.
pub const LAYOUT_DROP_VERB: &str = "tmuxy-layout-drop";

/// A layout to set, and the panes in its order: tmux gives a layout's cells
/// to the panes in the order it lists them, so they are swapped into it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowMove {
    pub layout: String,
    pub order: Vec<u32>,
}

impl RowMove {
    /// None for a layout that does not parse.
    pub fn to(layout: String) -> Option<Self> {
        let order = parse(&layout)?.panes();
        Some(RowMove { layout, order })
    }
}

/// The arrangements this machine's plugins add, by the value of
/// `@tmuxy-layout` that asks for each (`<plugin>.<layout>`). The host loads
/// them (`plugins::layouts`); a core without plugins has none.
#[derive(Debug, Clone, Default)]
pub struct Layouts(HashMap<String, Arc<dyn Arrangement>>);

impl Layouts {
    pub fn insert(&mut self, name: String, layout: Arc<dyn Arrangement>) {
        self.0.insert(name, layout);
    }

    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.0.keys().map(String::as_str)
    }

    /// The arrangement a window's tags ask for: the plugin layout
    /// `@tmuxy-layout` names, else the stack when it is `collapsible`.
    pub fn of(&self, layout: Option<&str>, collapsible: bool) -> Option<Arc<dyn Arrangement>> {
        layout
            .and_then(|name| self.0.get(name).cloned())
            .or_else(|| collapsible.then(|| Arc::new(Stack) as Arc<dyn Arrangement>))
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
