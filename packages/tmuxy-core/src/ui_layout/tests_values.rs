use super::*;
use crate::paths::Layout;

#[test]
fn a_line_of_output_is_its_first_line_without_control_characters() {
    let value = read_output("  42%\u{7}  \nsecond line\n").unwrap();
    assert_eq!(value.text, "  42%");
    assert_eq!(value.tooltip, None);
    let long = "x".repeat(1000);
    assert_eq!(
        read_output(&long).unwrap().text.len(),
        super::values::MAX_TEXT_CHARS
    );
    assert_eq!(read_output("").unwrap().text, "");
}

#[test]
fn a_json_object_gives_every_field_and_drops_what_is_unsafe() {
    let value =
        read_output(r#"{"text": "81%", "tooltip": "a\nb", "class": "warn", "percentage": 80.6}"#)
            .unwrap();
    assert_eq!(value.text, "81%");
    assert_eq!(value.tooltip.as_deref(), Some("a\nb"));
    assert_eq!(value.class.as_deref(), Some("warn"));
    assert_eq!(value.percentage, Some(81));
    let unsafe_value =
        read_output(r#"{"text": 7, "class": "x\" onclick=\"y", "percentage": 140}"#).unwrap();
    assert_eq!(unsafe_value.text, "7");
    assert_eq!(unsafe_value.class, None);
    assert_eq!(unsafe_value.percentage, None);
    assert!(read_output("{ not json").is_err());
}

#[test]
fn a_class_is_one_plain_word() {
    assert!(class_ok("ok"));
    assert!(class_ok("low-battery2"));
    assert!(!class_ok(""));
    assert!(!class_ok("Warn"));
    assert!(!class_ok("a b"));
    assert!(!class_ok("a_b"));
}

fn scratch() -> Layout {
    let root = std::env::temp_dir().join(format!("tmuxy-ui-values-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    Layout {
        config: root.join("config"),
        data: root.join("data"),
        state: root.join("state"),
        home: root.join("home"),
    }
}

#[test]
fn a_pushed_value_is_stored_cleaned_and_cleared() {
    let layout = scratch();
    let value = ItemValue {
        text: "build\ngreen".to_string(),
        class: Some("BAD CLASS".to_string()),
        ..ItemValue::default()
    };
    push(&layout, "user.build", Some(value)).unwrap();
    push(&layout, "user.other", Some(ItemValue::default())).unwrap();
    let stored = read_pushed(&layout);
    assert_eq!(stored["user.build"].text, "build");
    assert_eq!(stored["user.build"].class, None);
    push(&layout, "user.build", None).unwrap();
    let stored = read_pushed(&layout);
    assert!(!stored.contains_key("user.build"));
    assert!(stored.contains_key("user.other"));
    let _ = std::fs::remove_dir_all(layout.state.parent().unwrap());
}

#[test]
fn only_a_text_or_exec_item_takes_a_pushed_value() {
    let parsed = parse(
        r#"
[items."user.mine"]
kind = "text"
[items."user.run"]
kind = "exec"
exec = ["date"]
[items."user.button"]
kind = "action"
action = "core.tab.new"
"#,
    )
    .unwrap();
    let layout = resolve(&[Layer {
        origin: Origin::User,
        file: parsed.file,
        lines: parsed.lines,
    }]);
    assert_eq!(push_problem(&layout, "user.mine"), None);
    assert_eq!(push_problem(&layout, "user.run"), None);
    assert!(push_problem(&layout, "user.button")
        .unwrap()
        .contains("only a `text` or `exec` item"));
    assert!(push_problem(&layout, "user.mnie")
        .unwrap()
        .contains("did you mean `user.mine`"));
}
