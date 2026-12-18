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
    out.push_str(
        "\n/** The kinds of item each area takes (`ui_layout::Area::takes`). */\nexport const UI_AREA_TAKES = {\n",
    );
    for area in tmuxy_core::ui_layout::AREAS {
        let kinds: Vec<String> = area
            .takes
            .iter()
            .map(|k| super::quoted(k.as_str()))
            .collect();
        let _ = writeln!(out, "  {}: [{}],", super::quoted(area.id), kinds.join(", "));
    }
    out.push_str("} as const;\n");
    let _ = writeln!(
        out,
        "\n/** What `tmuxy ui run` puts before its request in `@tmuxy-focus-request` (`ui_layout::RUN_REQUEST_PREFIX`). */\n\
         export const UI_RUN_REQUEST_PREFIX = {};",
        super::quoted(tmuxy_core::ui_layout::RUN_REQUEST_PREFIX)
    );
    let separators: Vec<String> = tmuxy_core::ui_layout::TEXT_SEPARATORS
        .iter()
        .map(|c| super::ts_char(*c))
        .collect();
    let _ = writeln!(
        out,
        "\n/** Between the `text` items of the one query that expands them, so no `text` holds one (`ui_layout::TEXT_SEPARATORS`). */\n\
         export const UI_TEXT_SEPARATORS = [{}] as const;",
        separators.join(", ")
    );
}

fn layer(origin: tmuxy_core::ui_layout::Origin, text: &str) -> tmuxy_core::ui_layout::Layer {
    let parsed = tmuxy_core::ui_layout::parse(text).unwrap_or_default();
    tmuxy_core::ui_layout::Layer {
        origin,
        file: parsed.file,
        lines: parsed.lines,
    }
}

/// `layers` resolved, as a client receives them. Straight from the struct,
/// never through a `Value`: a `Value`'s key order follows serde_json's
/// `preserve_order`, which a workspace build turns on and a tmuxy-core one
/// does not.
fn payload_json(layers: &[tmuxy_core::ui_layout::Layer]) -> String {
    let layout = tmuxy_core::ui_layout::resolve(layers);
    format!(
        "{}\n",
        serde_json::to_string_pretty(&layout.payload()).unwrap_or_default()
    )
}

/// The shipped defaults alone, resolved as a client receives them: what a
/// client draws before a host has sent a layout, and with no host at all.
fn default_layout_json() -> String {
    use tmuxy_core::ui_layout::{Origin, DEFAULTS_TOML};
    payload_json(&[layer(Origin::Defaults, DEFAULTS_TOML)])
}

#[test]
fn the_ui_default_layout_is_ui_defaults_toml() {
    super::check(
        super::packages().join("tmuxy-ui/src/domain/ui/defaultLayout.gen.json"),
        default_layout_json(),
    );
}

/// Each built-in preset over the shipped defaults, resolved as a client
/// receives it once `tmuxy preset apply core:<id>` wrote it: what its story
/// draws.
fn preset_layout_json(text: &str) -> String {
    use tmuxy_core::ui_layout::{Origin, DEFAULTS_TOML};
    payload_json(&[
        layer(Origin::Defaults, DEFAULTS_TOML),
        layer(Origin::State, text),
    ])
}

#[test]
fn the_preset_stories_draw_the_built_in_presets() {
    for (id, text) in tmuxy_core::plugins::presets::builtin::sources() {
        super::check(
            super::packages().join(format!(
                "tmuxy-ui/src/stories/fixtures/presets/{id}.gen.json"
            )),
            preset_layout_json(text),
        );
    }
}
