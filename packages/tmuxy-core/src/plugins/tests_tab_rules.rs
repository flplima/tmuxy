//! `checked` and `disabled` on an action: what the manifest takes, and what
//! the inventory hands the menus.

use super::manifest::{self, TabRule};

const RULED: &str = r#"
[plugin]
api = 1
name = "rows"
version = "0.1.0"

[[layouts]]
id = "main"
title = "Main"
file = "main.wasm"

[[actions]]
id = "toggle"
title = "Rows"
menu = "pane"
checked = { layout = "main" }
disabled = { state = "locked", is = "yes" }
command = ["bin/toggle"]
"#;

#[test]
fn an_action_says_what_of_its_tab_checks_and_disables_it() {
    let m = manifest::parse(RULED).unwrap();
    let action = &m.actions[0];
    let checked = TabRule::Layout {
        layout: "main".into(),
    };
    assert_eq!(action.checked, Some(checked));
    let json = serde_json::to_value(action.disabled.as_ref().unwrap()).unwrap();
    assert_eq!(json, serde_json::json!({ "state": "locked", "is": "yes" }));

    let any = manifest::parse(&RULED.replace(", is = \"yes\"", "")).unwrap();
    let json = serde_json::to_value(any.actions[0].disabled.as_ref().unwrap()).unwrap();
    assert_eq!(json, serde_json::json!({ "state": "locked" }));
}

#[test]
fn a_rule_that_could_never_hold_is_an_error_on_its_line() {
    for (from, to, line, why) in [
        (
            "{ layout = \"main\" }",
            "{ layout = \"other\" }",
            16,
            "no [[layouts]] entry",
        ),
        ("{ layout = \"main\" }", "{}", 16, "either state"),
        (
            "{ layout = \"main\" }",
            "{ layout = \"main\", state = \"a\" }",
            16,
            "either state",
        ),
        (
            "state = \"locked\"",
            "state = \"Lock ed\"",
            17,
            "is not a key",
        ),
        (
            "is = \"yes\"",
            "is = \"a b\"",
            17,
            "no value a tab can hold",
        ),
        (
            "menu = \"pane\"",
            "menu = \"selection\"",
            16,
            "only for an action with menu",
        ),
    ] {
        let errs = manifest::parse(&RULED.replace(from, to)).unwrap_err();
        let first = errs[0].render("m.toml");
        assert!(first.starts_with(&format!("m.toml:{line}:")), "{first}");
        assert!(first.contains(why), "{first}");
    }
}
