//! What a theme's stylesheet says of itself: its palettes and default mode.

use super::*;

#[test]
fn a_theme_supports_the_modes_whose_blocks_declare_something() {
    assert_eq!(
        theme_modes(":root.theme-dark {\n  --a: 1;\n}\n:root.theme-light {\n}\n"),
        vec!["dark"]
    );
    assert_eq!(
        theme_modes(":root.theme-dark { --a: 1 } :root.theme-light { --a: 2 }"),
        vec!["dark", "light"]
    );
    assert!(theme_modes("body { color: red }").is_empty());
    for (name, css) in BUNDLED_THEMES {
        assert!(theme_modes(css).contains(&"dark"), "{name}");
        // The two light-first themes; every other built-in opens dark.
        let default = if matches!(*name, "charmmy.css" | "lisa.css") {
            "light"
        } else {
            "dark"
        };
        assert_eq!(theme_default_mode(css), Some(default), "{name}");
    }
}

#[test]
fn a_theme_declares_its_default_mode_in_a_plain_root_block() {
    for (css, mode) in [
        (":root { --theme-default-mode: dark; }", Some("dark")),
        (":root{--theme-default-mode:light}", Some("light")),
        (
            "@import url('a.css?x={;}');\n/* :root { } */\n:root {\n  /* why */\n  --theme-default-mode: light;\n}",
            Some("light"),
        ),
        (
            ".a::before { content: \"}\\\" {\"; }\n:root { --a: 1; --theme-default-mode: dark }",
            Some("dark"),
        ),
        // As in CSS, the last declaration is the one.
        (
            ":root { --theme-default-mode: dark } :root { --theme-default-mode: light } :root { --a: 1 }",
            Some("light"),
        ),
    ] {
        assert_eq!(theme_default_mode(css), mode, "{css}");
    }
    for css in [
        "",
        ":root.theme-dark { --theme-default-mode: dark }",
        ":root, body { --theme-default-mode: dark }",
        "@media (min-width: 1px) { :root { --theme-default-mode: dark } }",
        "/* :root { --theme-default-mode: dark } */",
        ":root { /* --theme-default-mode: dark; */ }",
        ":root { --theme-default-mode: auto }",
        ":root { --theme-default-mode: 'dark' }",
        ":root { --theme-default-mode: dark } :root { --theme-default-mode: dim }",
        ":root { --x-theme-default-mode: dark }",
    ] {
        assert_eq!(theme_default_mode(css), None, "{css}");
    }
}
