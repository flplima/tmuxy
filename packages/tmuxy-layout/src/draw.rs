//! How a layout has its tab drawn, and what a drag of a pane does in it.
//!
//! Everything is in cells of the grid on screen, fractions allowed, from its
//! top left corner. A pane's header is the row over its text: the row above
//! its cell, or the first row of a cell at the top.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// What [`crate::Arrangement::draw`] answers. Left empty, the panes are drawn
/// on tmux's cells and dragged as in any tab.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Drawing {
    /// Each pane drawn in a way of its own, by its number.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub looks: BTreeMap<u32, Look>,
    /// How a pane goes from one place to the next; the app's own way when
    /// left out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub motion: Option<Motion>,
    /// The panes a drag picks up. One in none of these is dragged as in any
    /// tab.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub drags: Vec<Drag>,
    /// Where they can be dropped.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub slots: Vec<Slot>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Look {
    /// The cell its text starts on, for a pane only moved: it keeps its size.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<At>,
    /// The box it is drawn in, its header included.
    #[serde(default, rename = "box", skip_serializing_if = "Option::is_none")]
    pub cells: Option<Cells>,
    /// How far it stands in from that box, in pixels.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inset: Option<Inset>,
    /// How strongly it is drawn, 0 to 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    /// Drawn as a card behind the others: its header, and a click opens it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub card: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct At {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Cells {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Inset {
    #[serde(default)]
    pub left: f64,
    #[serde(default)]
    pub right: f64,
}

/// Milliseconds, and the four numbers of a CSS `cubic-bezier`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Motion {
    pub ms: u32,
    pub curve: [f64; 4],
}

/// Panes a drag of any one of them picks up together.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Drag {
    pub panes: Vec<u32>,
    /// The places where a release would change nothing.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub not: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Slot {
    /// The number [`crate::Arrangement::land`] is asked with.
    pub place: u32,
    /// Where the pointer drops there. The first slot under it wins.
    pub over: Cells,
    /// The line that shows it: along one edge of these panes together.
    pub along: Vec<u32>,
    pub edge: Edge,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Edge {
    Top,
    Bottom,
}
