//! The wire field names of every struct the backend sends the client, as serde
//! names them (`tmuxy_core::serde_fields`), for the client's Effect schemas
//! (`domain/wire.ts`) to be held to by `domain/__tests__/wireFields.test.ts`.

use std::fmt::Write as _;

use tmuxy_core::host::{KeyBinding, KeyBindings};
use tmuxy_core::serde_fields::names;
use tmuxy_core::{PaneDelta, TmuxDelta, TmuxPane, TmuxState, TmuxWindow, WindowDelta};

use super::{quoted, HEADER};

/// Prettier's line width (`package.json`), past which an array breaks a line an item.
const PRINT_WIDTH: usize = 100;

/// Each wire struct by its Rust name, with its field names.
fn wire_structs() -> Vec<(&'static str, &'static [&'static str])> {
    let structs = [
        ("TmuxState", names::<TmuxState>()),
        ("TmuxPane", names::<TmuxPane>()),
        ("TmuxWindow", names::<TmuxWindow>()),
        ("TmuxDelta", names::<TmuxDelta>()),
        ("PaneDelta", names::<PaneDelta>()),
        ("WindowDelta", names::<WindowDelta>()),
        (
            "ImagePlacement",
            names::<tmuxy_core::control_mode::images::ImagePlacement>(),
        ),
        ("KeyBindings", names::<KeyBindings>()),
        ("KeyBinding", names::<KeyBinding>()),
    ];
    structs
        .into_iter()
        .map(|(name, fields)| {
            (
                name,
                fields.unwrap_or_else(|| panic!("{name} is no plain struct")),
            )
        })
        .collect()
}

pub fn typescript() -> String {
    let mut out = String::new();
    for line in HEADER.lines() {
        let _ = writeln!(out, "// {line}");
    }
    out.push_str(
        "\n/** The wire field names of each struct the backend sends, by its Rust name (`serde_fields`). */\n\
         export const WIRE_FIELDS = {\n",
    );
    for (name, fields) in wire_structs() {
        let items: Vec<String> = fields.iter().map(|f| quoted(f)).collect();
        let one_line = format!("  {name}: [{}],", items.join(", "));
        if one_line.len() <= PRINT_WIDTH {
            let _ = writeln!(out, "{one_line}");
        } else {
            let _ = writeln!(out, "  {name}: [");
            for item in items {
                let _ = writeln!(out, "    {item},");
            }
            out.push_str("  ],\n");
        }
    }
    out.push_str("} as const;\n");
    out
}
