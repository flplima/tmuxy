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
    let _ = writeln!(
        out,
        "\n/** What `tmuxy ui run` puts before its request in `@tmuxy-focus-request` (`ui_layout::RUN_REQUEST_PREFIX`). */\n\
         export const UI_RUN_REQUEST_PREFIX = {};",
        super::quoted(tmuxy_core::ui_layout::RUN_REQUEST_PREFIX)
    );
}

/// The shipped defaults alone, resolved as a client receives them: what a
/// client draws before a host has sent a layout, and with no host at all.
fn default_layout_json() -> String {
    use tmuxy_core::ui_layout::{parse, resolve, Layer, Origin, DEFAULTS_TOML};
    let parsed = parse(DEFAULTS_TOML).unwrap_or_default();
    let layout = resolve(&[Layer {
        origin: Origin::Defaults,
        file: parsed.file,
        lines: parsed.lines,
    }]);
    // Straight from the struct, never through a `Value`: a `Value`'s key
    // order follows serde_json's `preserve_order`, which a workspace build
    // turns on and a tmuxy-core one does not.
    format!(
        "{}\n",
        serde_json::to_string_pretty(&layout.payload()).unwrap_or_default()
    )
}

#[test]
fn the_ui_default_layout_is_ui_defaults_toml() {
    super::check(
        super::packages().join("tmuxy-ui/src/domain/ui/defaultLayout.gen.json"),
        default_layout_json(),
    );
}
