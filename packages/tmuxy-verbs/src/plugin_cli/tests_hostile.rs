//! The install gate prints a manifest's text on a terminal: whatever a
//! manifest holds (here set after parsing, as an older or hand-built one
//! could), the table carries no control byte but the newlines it wrote.

use super::gate::{self, Subject};
use tmuxy_core::plugins::manifest::{self, LinkMatch, Manifest, SettingType};

const CLEAN: &str = r#"
[plugin]
api = 1
name = "clock"
version = "1.0.0"
description = "A clock"

[[actions]]
id = "open"
title = "Open"
command = ["bin/open"]

[[cli]]
verb = "tool"
command = ["bin/cli"]

[[guards]]
id = "dirty"
on = "pane.close"
command = ["bin/check"]

[[link_handlers]]
id = "artifact"
match = "url"
hosts = ["claude.ai"]
path_regex = "/a/[0-9]+"
action = "open"

[[link_handlers]]
id = "lines"
match = "text"
pattern = "[0-9]+"
action = "open"

[[settings]]
key = "mode"
type = "enum"
values = ["fast", "slow"]

[[themes]]
id = "dark"
file = "themes/dark.css"

[ui.items."clock.time"]
kind = "exec"
title = "Time"
exec = ["bin/time"]
interval = 10

[ui.items."clock.site"]
kind = "panel"
page = "pages/site.html"

[ui.areas."status.right"]
add = ["clock.time"]
"#;

const EVIL: &str = "x\u{1b}[2K\u{1b}[1A\u{1b}[2K\r\n  commit  forged\u{202e}\u{200b}";

fn render(m: &Manifest, previous: Option<&Manifest>, color: bool) -> String {
    gate::render(
        &Subject {
            manifest: m,
            source: EVIL,
            sha: None,
            previous: previous.map(|p| (p, None)),
        },
        color,
    )
}

fn hostile() -> Manifest {
    let mut m = manifest::parse(CLEAN).unwrap();
    m.version = EVIL.into();
    m.description = EVIL.into();
    m.requires = vec![EVIL.into()];
    m.actions[0].title = EVIL.into();
    m.actions[0].command = vec!["bin/open".into(), EVIL.into()];
    m.cli[0].command = vec!["bin/cli".into(), EVIL.into()];
    m.guards[0].command = vec!["bin/check".into(), EVIL.into()];
    for h in &mut m.link_handlers {
        match &mut h.matcher {
            LinkMatch::Url { path_regex, .. } => *path_regex = Some(EVIL.into()),
            LinkMatch::Text { pattern } => *pattern = EVIL.into(),
        }
    }
    m.settings[0].kind = SettingType::Enum(vec!["fast".into(), EVIL.into()]);
    m.themes[0].file = EVIL.into();
    let ui = m.ui.as_mut().unwrap();
    for def in ui.file.items.values_mut() {
        if let Some(exec) = &mut def.exec {
            exec.push(EVIL.into());
        }
        if def.page.is_some() {
            def.page = Some(EVIL.into());
        }
    }
    m
}

fn assert_only_written_newlines(text: &str) {
    let bad: Vec<char> = text
        .chars()
        .filter(|&c| tmuxy_core::plugins::manifest::is_hostile_char(c, false) && c != '\n')
        .collect();
    assert!(bad.is_empty(), "control bytes {bad:?} in:\n{text:?}");
}

#[test]
fn a_gate_table_holds_no_control_character_a_manifest_supplied() {
    let m = hostile();
    let text = render(&m, None, false);
    assert_only_written_newlines(&text);
    assert!(text.contains("\\u{1b}[2K"), "{text}");
    let forged = text.lines().filter(|l| l.starts_with("  commit  ")).count();
    assert_eq!(forged, 1, "{text}");
}

#[test]
fn an_update_table_and_its_changes_are_escaped_too() {
    let old = manifest::parse(CLEAN).unwrap();
    let new = hostile();
    let text = render(&new, Some(&old), true);
    let text = text
        .replace("\x1b[0m", "")
        .replace("\x1b[1m", "")
        .replace("\x1b[33m", "")
        .replace("\x1b[31m", "");
    assert_only_written_newlines(&text);
    assert!(text.contains("changes"), "{text}");
    let removed = render(&old, Some(&new), false);
    assert_only_written_newlines(&removed);
}
