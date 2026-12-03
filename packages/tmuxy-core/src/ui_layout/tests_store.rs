use super::store::{edit_over, load_over};
use super::*;
use crate::paths::{self, Layout};

const DEFAULTS: &str = r#"
[areas."menu.app"]
items = ["core.a", "core.b"]

[areas."menu.pane"]
items = ["core.c"]

[areas."status.left"]

[items."core.a"]
kind = "action"

[items."core.b"]
kind = "action"

[items."core.c"]
kind = "action"

[items."core.sep"]
kind = "separator"
"#;

fn scratch(name: &str) -> Layout {
    let root = std::env::temp_dir().join(format!("tmuxy-ui-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    Layout {
        config: root.join("config"),
        data: root.join("data"),
        state: root.join("state"),
        home: root.join("home"),
    }
}

fn write_ui_toml(layout: &Layout, text: &str) {
    std::fs::create_dir_all(&layout.config).unwrap();
    std::fs::write(layout.path(&paths::UI_FILE), text).unwrap();
}

fn ids(layout: &ResolvedLayout, area: &str) -> Vec<String> {
    layout
        .area(area)
        .unwrap()
        .iter()
        .map(|placed| placed.id.clone())
        .collect()
}

fn run(layout: &Layout, change: Edit) -> ResolvedLayout {
    edit_over(layout, DEFAULTS, &[], change).unwrap()
}

fn hide(id: &str, area: Option<&str>) -> Edit {
    Edit::Hide {
        id: id.to_string(),
        area: area.map(str::to_string),
    }
}

fn unhide(id: &str, area: Option<&str>) -> Edit {
    Edit::Unhide {
        id: id.to_string(),
        area: area.map(str::to_string),
        position: Position::Last,
    }
}

fn moved(id: &str, area: &str, position: Position) -> Edit {
    Edit::Move {
        id: id.to_string(),
        area: area.to_string(),
        position,
    }
}

#[test]
fn edits_round_trip_through_the_state_file_and_keep_its_other_keys() {
    let layout = scratch("edits");
    std::fs::create_dir_all(&layout.state).unwrap();
    std::fs::write(layout.state_file(), r#"{"theme":"nord"}"#).unwrap();

    let after = run(&layout, hide("core.a", Some("menu.app")));
    assert_eq!(ids(&after, "menu.app"), ["core.b"]);
    let after = run(&layout, unhide("core.a", Some("menu.app")));
    assert_eq!(ids(&after, "menu.app"), ["core.a", "core.b"]);

    let after = run(
        &layout,
        moved("core.c", "menu.app", Position::Before("core.b".into())),
    );
    assert_eq!(ids(&after, "menu.app"), ["core.a", "core.c", "core.b"]);
    assert_eq!(ids(&after, "menu.pane"), Vec::<String>::new());
    let after = run(&layout, moved("core.b", "menu.app", Position::First));
    assert_eq!(ids(&after, "menu.app"), ["core.b", "core.a", "core.c"]);
    let after = run(
        &layout,
        moved("core.a", "menu.app", Position::After("core.c".into())),
    );
    assert_eq!(ids(&after, "menu.app"), ["core.b", "core.c", "core.a"]);
    assert_eq!(after.area("menu.app").unwrap()[1].origin, Origin::State);

    let after = run(&layout, hide("core.b", None));
    assert_eq!(ids(&after, "menu.app"), ["core.c", "core.a"]);
    // A hidden item put back into an area it was never in goes last there.
    let after = run(&layout, unhide("core.b", Some("status.left")));
    assert_eq!(ids(&after, "status.left"), ["core.b"]);
    // Put back at a place, it goes there.
    run(&layout, hide("core.c", Some("menu.app")));
    let after = run(
        &layout,
        Edit::Unhide {
            id: "core.c".into(),
            area: Some("menu.app".into()),
            position: Position::After("core.b".into()),
        },
    );
    assert_eq!(ids(&after, "menu.app"), ["core.b", "core.c", "core.a"]);

    let state: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(layout.state_file()).unwrap()).unwrap();
    assert_eq!(state["theme"], "nord");
    assert!(
        state[STATE_KEY]["areas"]["menu.app"]["add"].is_array(),
        "{state}"
    );

    let after = run(
        &layout,
        Edit::Reset {
            area: Some("menu.app".into()),
        },
    );
    assert_eq!(ids(&after, "menu.app"), ["core.a", "core.b"]);
    assert_eq!(ids(&after, "menu.pane"), Vec::<String>::new());
    let after = run(&layout, Edit::Reset { area: None });
    assert_eq!(ids(&after, "menu.pane"), ["core.c"]);
    let state: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(layout.state_file()).unwrap()).unwrap();
    assert_eq!(state, serde_json::json!({ "theme": "nord" }));
}

#[test]
fn an_edit_of_what_ui_toml_sets_is_refused() {
    let layout = scratch("pinned");
    write_ui_toml(
        &layout,
        "[areas.\"menu.pane\"]\nitems = [\"core.c\"]\n\n[items.\"core.a\"]\ntitle = \"Mine\"\n",
    );
    for change in [
        hide("core.a", None),
        moved("core.a", "status.left", Position::Last),
        hide("core.b", Some("menu.pane")),
        moved("core.c", "menu.app", Position::Last),
    ] {
        match edit_over(&layout, DEFAULTS, &[], change.clone()) {
            Err(EditError::Pinned(message)) => assert!(message.contains("ui.toml"), "{message}"),
            other => panic!("{change:?}: {other:?}"),
        }
    }
    assert!(!layout.state_file().exists());
    let after = run(&layout, hide("core.b", Some("menu.app")));
    assert_eq!(ids(&after, "menu.app"), ["core.a"]);
}

#[test]
fn an_edit_names_a_known_item_area_and_place() {
    let layout = scratch("unknown");
    let refused = |change| edit_over(&layout, DEFAULTS, &[], change).unwrap_err();
    assert_eq!(
        refused(hide("core.aa", None)),
        EditError::UnknownItem("unknown item `core.aa`; did you mean `core.a`?".into())
    );
    assert_eq!(
        refused(hide("core.a", Some("menu.ap"))),
        EditError::UnknownArea("unknown area `menu.ap`; did you mean `menu.app`?".into())
    );
    assert!(matches!(
        refused(moved("core.sep", "status.left", Position::Last)),
        EditError::Refused(_)
    ));
    assert!(matches!(
        refused(moved(
            "core.c",
            "menu.app",
            Position::After("core.x".into())
        )),
        EditError::Refused(_)
    ));
}

#[test]
fn a_ui_toml_that_does_not_parse_is_left_out_and_said() {
    let layout = scratch("broken");
    write_ui_toml(&layout, "[areas.\"menu.app\"]\nitems = [\n");
    let loaded = load_over(&layout, DEFAULTS, &[]);
    assert!(loaded.user_error.is_some());
    assert_eq!(ids(&loaded.layout, "menu.app"), ["core.a", "core.b"]);
    assert!(matches!(
        edit_over(&layout, DEFAULTS, &[], hide("core.a", None)),
        Err(EditError::Refused(_))
    ));
}

#[test]
fn config_check_reports_ui_toml_with_file_and_line() {
    let layout = scratch("check");
    let actions = [core_actions(), vec![plugin_action("notes", "open", "Open")]].concat();
    assert!(check(&layout, &[], &actions).is_none());
    write_ui_toml(
        &layout,
        "[areas.\"menu.app\"]\nadd = [\"user.nope\"]\n\n[items.\"user.x\"]\nkind = \"text\"\ntitel = \"x\"\n\n\
         [items.\"user.y\"]\nkind = \"action\"\naction = \"core.overview.toggel\"\n\n\
         [items.\"user.z\"]\nkind = \"action\"\naction = \"notes.open\"\n\n\
         [items.\"user.w\"]\nkind = \"action\"\n",
    );
    let (file, problems) = check(&layout, &[], &actions).unwrap();
    assert_eq!(file, layout.path(&paths::UI_FILE));
    let found: Vec<(Option<usize>, &str)> = problems
        .iter()
        .map(|p| (p.line, p.message.as_str()))
        .collect();
    assert_eq!(
        found,
        [
            (Some(2), "`user.nope` in `menu.app` names no item"),
            (Some(6), "unknown item key `titel`; did you mean `title`?"),
            (
                Some(8),
                "`user.y`: tmuxy has no action `core.overview.toggel`; did you mean `core.overview.toggle`?"
            ),
            (Some(16), "`user.w`: an `action` item needs an `action`"),
        ]
    );
    assert!(problems
        .iter()
        .all(|p| p.kind == crate::session::ProblemKind::Ui && p.file == file));
}
