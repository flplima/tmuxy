//! Write a tmuxy layout.
//!
//! A layout keeps the panes of a tab in shape. It is pure: given the tab's
//! layout as tmux writes it, it answers with another. Implement
//! [`Arrangement`], name it in [`export_layout!`], and build the crate as a
//! `cdylib` for `wasm32-unknown-unknown`: that module is what a plugin's
//! `[[layouts]]` entry points at. `examples/main_column.rs` is one, whole.

mod draw;
mod tree;
mod wire;

pub use draw::{At, Cells, Drag, Drawing, Edge, Inset, Look, Motion, Slot};
pub use tree::{checksum, parse, serialize, Node};
pub use wire::{answer, answer_bytes, Answer, Request, Setting, Settings};

/// Keeps a window's panes in shape around the active one. Only
/// [`Arrangement::arrange`] has to be said.
///
/// Every layout is tmux's own string. An answer holds the same panes, in
/// cells that fill the window exactly ([`Node::is_sound`]); tmuxy moves the
/// panes into the order the answer names them in.
pub trait Arrangement: std::fmt::Debug + Send + Sync {
    /// How many lines taller than the client the window is made.
    fn extra_rows(&self, _layout: &str, _active: u32) -> u32 {
        0
    }

    /// The same, for a layout that goes by the `screen`'s own rows: the
    /// client's, which the window's height does not tell once it is taller.
    fn extra_rows_on(&self, layout: &str, active: u32, _screen: u32) -> u32 {
        self.extra_rows(layout, active)
    }

    /// The layout in shape around `active`; None when it already is, or
    /// cannot be. With `size`, the box (columns, rows) the window is about
    /// to be given, the answer is fitted to it and given even when the shape
    /// is already right. Without it the answer must settle: arranging an
    /// arranged layout gives None, or each change echoes another.
    fn arrange(&self, layout: &str, active: u32, size: Option<(u32, u32)>) -> Option<String>;

    /// The layout the window is left with once it is no longer arranged;
    /// None leaves it as it is.
    fn undo(&self, _layout: &str) -> Option<String> {
        None
    }

    /// How the window is drawn while its layout is `layout`, and where its
    /// panes can be dragged. None draws it as tmux has it.
    fn draw(&self, _layout: &str, _active: u32) -> Option<Drawing> {
        None
    }

    /// The same, for a layout that goes by its plugin's `[[settings]]`: how
    /// fast its panes move, say.
    fn draw_with(&self, layout: &str, active: u32, _settings: &Settings) -> Option<Drawing> {
        self.draw(layout, active)
    }

    /// The window with `pane` dropped at `place`, a number that means what
    /// this layout says it does ([`Slot::place`]); `active` is the pane it is arranged around.
    /// None when that changes nothing or cannot be done.
    fn land(&self, _layout: &str, _active: u32, _pane: u32, _place: usize) -> Option<String> {
        None
    }
}
