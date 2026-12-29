//! A manifest's text reaches a terminal at the install gate: a control,
//! bidi or invisible character in any field is refused at parse, so `check`
//! and the index reject it too, while accents, emoji and CJK stay allowed.

use super::manifest;

const TEMPLATE: &str = r#"
[plugin]
api = 1
name = "hostile"
version = "@@version@@"
description = "@@description@@"

[[actions]]
id = "open"
title = "@@title@@"
command = ["bin/open", "@@action@@"]

[[cli]]
verb = "tool"
command = ["bin/cli", "@@cli@@"]

[[guards]]
id = "dirty"
on = "pane.close"
command = ["bin/check", "@@guard@@"]

[[link_handlers]]
id = "artifact"
match = "url"
hosts = ["claude.ai"]
path_regex = "/a/@@path_regex@@"
action = "open"

[[link_handlers]]
id = "lines"
match = "text"
pattern = "@@pattern@@[0-9]+"
action = "open"

[[settings]]
key = "mode"
type = "enum"
values = ["fast", "@@value@@"]

[[settings]]
key = "greeting"
type = "string"
default = "hi @@default@@"

[[themes]]
id = "dark"
file = "themes/@@theme@@dark.css"

[ui.items."hostile.time"]
kind = "exec"
title = "Time @@item_title@@"
exec = ["bin/time", "@@exec@@"]
interval = 10

[ui.items."hostile.site"]
kind = "panel"
page = "pages/@@page@@site.html"

[ui.items."hostile.note"]
kind = "text"
text = "note @@item_text@@"

[ui.areas."status.right"]
add = ["hostile.time"]
"#;

const FIELDS: [&str; 16] = [
    "default",
    "item_title",
    "item_text",
    "version",
    "description",
    "title",
    "action",
    "cli",
    "guard",
    "path_regex",
    "pattern",
    "value",
    "theme",
    "exec",
    "page",
    "action",
];

fn text_with(field: &str, payload: &str) -> String {
    let mut text = TEMPLATE.to_string();
    for f in FIELDS {
        let marker = format!("@@{f}@@");
        let filler = if f == "version" { "1.0.0" } else { "ok" };
        text = text.replace(&marker, if f == field { payload } else { filler });
    }
    text
}

/// TOML escapes, as a manifest author would write them.
const HOSTILE: [&str; 10] = [
    r"\u2800",
    r"\u001b[2K\u001b[1A\r",
    r"\n  commit  abc",
    r"\u0007",
    r"\u007f",
    r"\u202e",
    r"\u2066",
    r"\u200b",
    r"\u3164",
    r"\ufeff",
];

#[test]
fn the_template_itself_is_a_valid_manifest() {
    manifest::parse(&text_with("none", "ok")).unwrap();
}

#[test]
fn a_control_or_invisible_character_is_refused_in_every_text_field() {
    for field in FIELDS {
        for payload in HOSTILE {
            // A description is text of its own: a newline is allowed there.
            if field == "description" && payload.starts_with(r"\n") {
                continue;
            }
            let text = text_with(field, &format!("x{payload}y"));
            assert!(
                manifest::parse(&text).is_err(),
                "{field} accepted {payload}"
            );
        }
    }
}

#[test]
fn a_joiner_is_refused_in_a_path_or_argv_but_kept_in_a_title() {
    for field in [
        "action",
        "cli",
        "guard",
        "path_regex",
        "pattern",
        "value",
        "theme",
        "exec",
        "page",
    ] {
        for joiner in [r"\u200d", r"\u200c", r"\ufe0f"] {
            let text = text_with(field, &format!("x{joiner}y"));
            assert!(manifest::parse(&text).is_err(), "{field} accepted {joiner}");
        }
    }
    for field in ["title", "description"] {
        let text = text_with(field, r"👩\u200d💻 é 日本語 \ufe0f");
        manifest::parse(&text).unwrap_or_else(|e| panic!("{field}: {e:?}"));
    }
}

#[test]
fn ordinary_unicode_is_allowed_in_every_text_field() {
    for field in FIELDS {
        let text = text_with(field, "café 日本語 😀");
        if matches!(field, "version") {
            continue;
        }
        let parsed = manifest::parse(&text);
        // A path or regex with Unicode in it is still a valid one.
        assert!(parsed.is_ok(), "{field}: {:?}", parsed.err());
    }
}

#[test]
fn escaping_leaves_ordinary_text_and_writes_the_rest_out() {
    assert_eq!(manifest::escape_hostile("café 😀"), "café 😀");
    assert_eq!(
        manifest::escape_hostile("a\u{1b}[2K\nb\u{202e}"),
        "a\\u{1b}[2K\\u{a}b\\u{202e}"
    );
}
