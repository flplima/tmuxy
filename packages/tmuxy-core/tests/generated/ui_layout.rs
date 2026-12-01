//! The layout's names the UI checks a pushed layout against.

use std::fmt::Write as _;

/// The layout's area ids and item kinds (`ui_layout::AREAS`, `Kind::ALL`),
/// which the client checks a pushed layout against.
pub fn names(out: &mut String) {
    let areas: Vec<&str> = tmuxy_core::ui_layout::AREAS.iter().map(|a| a.id).collect();
    let kinds: Vec<&str> = tmuxy_core::ui_layout::Kind::ALL
        .iter()
        .map(|k| k.as_str())
        .collect();
    for (name, about, values) in [
        (
            "UI_AREAS",
            "The areas of the chrome's layout (`ui_layout::AREAS`).",
            areas,
        ),
        (
            "UI_ITEM_KINDS",
            "What a layout item can be (`ui_layout::Kind`).",
            kinds,
        ),
    ] {
        let _ = writeln!(out, "\n/** {about} */\nexport const {name} = [");
        for value in values {
            let _ = writeln!(out, "  {},", super::quoted(value));
        }
        out.push_str("] as const;\n");
    }
}
