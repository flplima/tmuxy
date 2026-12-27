use super::*;

fn layer(origin: Origin, text: &str) -> Layer {
    let parsed = parse(text).unwrap();
    assert_eq!(parsed.problems, vec![], "{text}");
    Layer {
        origin,
        file: parsed.file,
        lines: parsed.lines,
    }
}

fn ids(layout: &ResolvedLayout, area: &str) -> Vec<String> {
    layout
        .area(area)
        .unwrap()
        .iter()
        .map(|placed| placed.id.clone())
        .collect()
}

const DEFAULTS: &str = r#"
[areas."menu.app"]
items = ["core.a", "core.b", "core.c"]

[areas."status.left"]

[items."core.a"]
kind = "action"
title = "A"
action = "pane.split"

[items."core.b"]
kind = "action"
title = "B"

[items."core.c"]
kind = "separator"

[items."core.tabs"]
kind = "builtin"
"#;

fn problems(text: &str) -> Vec<(Option<usize>, String)> {
    parse(text)
        .unwrap()
        .problems
        .into_iter()
        .map(|p| (p.line, p.message))
        .collect()
}

#[test]
fn a_file_that_does_not_parse_is_refused_with_its_line() {
    let err = parse("[areas.\"menu.app\"]\nitems = [\"core.a\"\n").unwrap_err();
    assert_eq!(err.line, Some(2), "{err:?}");
}

#[test]
fn unknown_names_are_skipped_and_reported_with_line_and_nearest_name() {
    let text = r##"[areas."menu.ap"]
items = ["core.a"]

[areas."status.left"]
itmes = ["core.a"]

[items."user.x"]
kind = "acton"
titel = "X"
text = "#(date)"

[items."User X"]
kind = "text"

[colours]
"##;
    assert_eq!(
        problems(text),
        vec![
            (
                Some(1),
                "unknown area `menu.ap`; did you mean `menu.app`?".to_string()
            ),
            (
                Some(5),
                "unknown area key `itmes`; did you mean `items`?".to_string()
            ),
            (
                Some(8),
                "item `user.x`: unknown kind `acton`; did you mean `action`?".to_string()
            ),
            (
                Some(9),
                "unknown item key `titel`; did you mean `title`?".to_string()
            ),
            (
                Some(10),
                "item `user.x`: `text` may not run a command: a '#(' format runs a shell"
                    .to_string()
            ),
            (
                Some(12),
                "`User X` is not an item id: use lowercase letters, digits, `.` and `-`"
                    .to_string()
            ),
            (Some(15), "unknown key `colours`".to_string()),
        ]
    );
}

#[test]
fn a_wrong_type_and_an_add_with_two_positions_are_reported() {
    let text = r#"[areas."menu.app"]
add = [{ id = "core.a", first = true, after = "core.b" }, "core.b"]

[items."user.y"]
kind = "text"
interval = "often"
"#;
    let parsed = parse(text).unwrap();
    let found: Vec<Option<usize>> = parsed.problems.iter().map(|p| p.line).collect();
    assert_eq!(found, vec![Some(2), Some(4)], "{:?}", parsed.problems);
    assert_eq!(
        parsed.file.areas["menu.app"].add,
        vec![AddEntry::Id("core.b".to_string())]
    );
    assert!(!parsed.file.items.contains_key("user.y"));
}

#[test]
fn layers_merge_in_order_items_replace_then_hide_then_add() {
    let state = layer(
        Origin::State,
        r#"[areas."menu.app"]
hide = ["core.b"]
add = [{ id = "core.c", first = true }]
"#,
    );
    let user = layer(
        Origin::User,
        r#"[areas."menu.app"]
add = [{ id = "user.d", after = "core.a" }, { id = "core.b", before = "core.c" }]

[items."user.d"]
kind = "action"
title = "D"
"#,
    );
    let layout = resolve(&[layer(Origin::Defaults, DEFAULTS), state, user]);
    assert_eq!(layout.problems, vec![]);
    assert_eq!(
        ids(&layout, "menu.app"),
        ["core.b", "core.c", "core.a", "user.d"]
    );
    let origins: Vec<Origin> = layout
        .area("menu.app")
        .unwrap()
        .iter()
        .map(|placed| placed.origin)
        .collect();
    assert_eq!(
        origins,
        [Origin::User, Origin::State, Origin::Defaults, Origin::User]
    );

    let replaced = resolve(&[
        layer(Origin::Defaults, DEFAULTS),
        layer(
            Origin::User,
            "[areas.\"menu.app\"]\nitems = [\"core.c\", \"core.a\", \"core.c\"]\n",
        ),
    ]);
    assert_eq!(ids(&replaced, "menu.app"), ["core.c", "core.a"]);
    assert!(replaced.pinned_areas.contains("menu.app"));
}

#[test]
fn every_key_remembers_the_layer_that_set_it() {
    let user = layer(
        Origin::User,
        "[items.\"core.a\"]\ntitle = \"Split right\"\n",
    );
    let layout = resolve(&[layer(Origin::Defaults, DEFAULTS), user]);
    let item = &layout.items["core.a"];
    assert_eq!(item.def.title.as_deref(), Some("Split right"));
    assert_eq!(item.defined_by, Origin::Defaults);
    assert_eq!(item.origins["title"], Origin::User);
    assert_eq!(item.origins["action"], Origin::Defaults);
    let shown = layout.to_json(true);
    assert_eq!(
        shown["items"]["core.a"]["keys"]["title"]["origin"],
        "ui.toml"
    );
    assert_eq!(
        shown["areas"]["menu.app"][0],
        serde_json::json!({ "id": "core.a", "origin": "ui.defaults.toml" })
    );
    assert!(layout.pinned.contains("core.a"));
    assert!(!layout.pinned.contains("core.b"));
}

#[test]
fn only_the_plugin_that_owns_a_panel_names_its_data_file() {
    let plugin = layer(
        Origin::plugin("views"),
        r#"[items."views.board"]
kind = "panel"
page = "pages/board.html"
data = "board.json"
"#,
    );
    let user = layer(
        Origin::User,
        r#"[items."views.board"]
data = "other.json"

[items."user.page"]
kind = "panel"
page = "pages/mine.html"
data = "mine.json"
"#,
    );
    let layout = resolve(&[layer(Origin::Defaults, DEFAULTS), plugin, user]);
    let messages: Vec<&str> = layout.problems.iter().map(|p| p.message.as_str()).collect();
    let why =
        "`data` is a plugin panel's key; a page of your own reads `<page>.data.json` beside it";
    assert_eq!(
        messages,
        [
            format!("`user.page`: {why}"),
            format!("`views.board`: {why}")
        ]
    );
    assert!(layout.problems.iter().all(|p| p.origin == Origin::User));
    assert_eq!(
        layout.items["views.board"].def.data.as_deref(),
        Some("board.json")
    );
    assert_eq!(layout.items["user.page"].def.data, None);
    assert_eq!(
        layout.items["user.page"].def.page.as_deref(),
        Some("pages/mine.html")
    );
}

#[test]
fn the_merge_reports_what_it_cannot_place() {
    let user = layer(
        Origin::User,
        r#"[areas."menu.app"]
add = ["user.gone", { id = "core.tabs", before = "core.nope" }]

[areas."status.left"]
items = ["core.c"]

[items."core.tabs"]
kind = "action"

[items."core.b"]
hidden = true
exec = ["date"]

[items."user.mine"]
kind = "builtin"

[items."core.new"]
kind = "text"
"#,
    );
    let layout = resolve(&[layer(Origin::Defaults, DEFAULTS), user]);
    let messages: Vec<&str> = layout.problems.iter().map(|p| p.message.as_str()).collect();
    assert_eq!(
        messages,
        [
            "`core.new` names no item to change; an item ui.toml defines takes the `user.` prefix",
            "`core.tabs` is `builtin`: its kind cannot be changed",
            "`user.mine`: only a `core.` item can be `builtin`",
            "`core.b`: `exec` means nothing for kind `action`",
            "`core.tabs` goes next to `core.nope`, which `menu.app` does not hold; it goes last",
            "`user.gone` in `menu.app` names no item",
            "`core.c` is a `separator` item, which `status.left` does not take",
        ]
    );
    assert!(layout.problems.iter().all(|p| p.origin == Origin::User));
    assert_eq!(layout.problems[0].line, Some(17));
    // Hidden is out of every area; a builtin may sit in a menu.
    assert_eq!(ids(&layout, "menu.app"), ["core.a", "core.c", "core.tabs"]);
    assert_eq!(ids(&layout, "status.left"), Vec::<String>::new());
}

#[test]
fn the_payload_is_what_a_client_reads() {
    let layout = resolve(&[layer(Origin::Defaults, DEFAULTS)]);
    let payload = serde_json::to_value(layout.payload()).unwrap();
    assert_eq!(
        payload["areas"]["menu.app"],
        serde_json::json!(["core.a", "core.b", "core.c"])
    );
    assert_eq!(payload["areas"]["phone.keys"], serde_json::json!([]));
    assert_eq!(
        payload["items"]["core.a"],
        serde_json::json!({ "kind": "action", "title": "A", "action": "pane.split" })
    );
    assert_eq!(payload["pinnedAreas"], serde_json::json!([]));
}

#[test]
fn the_shipped_defaults_declare_every_area_and_parse_clean() {
    let parsed = parse(DEFAULTS_TOML).unwrap();
    assert_eq!(parsed.problems, vec![]);
    let declared: Vec<&str> = parsed.file.areas.keys().map(String::as_str).collect();
    let mut every: Vec<&str> = AREAS.iter().map(|area| area.id).collect();
    every.sort_unstable();
    assert_eq!(declared, every);
}

/// The phone's sheet takes `list` panels and the tree; a `pane` or `page`
/// panel needs a pane of its own and is refused with its line.
#[test]
fn the_phone_sheet_refuses_a_pane_or_page_panel() {
    let defaults = parse(DEFAULTS_TOML).unwrap();
    let user = layer(
        Origin::User,
        r#"[areas."phone.bottom"]
add = ["user.todo", "user.shell", "user.site", "core.panel.tree"]

[items."user.todo"]
kind = "panel"
view = "list"
exec = ["./todo"]

[items."user.shell"]
kind = "panel"
view = "pane"

[items."user.site"]
kind = "panel"
page = "site.html"
"#,
    );
    let layout = resolve(&[
        Layer {
            origin: Origin::Defaults,
            file: defaults.file,
            lines: defaults.lines,
        },
        user,
    ]);
    assert_eq!(
        ids(&layout, "phone.bottom"),
        [
            "core.phone.menu",
            "core.phone.tree",
            "core.phone.dock",
            "user.todo",
            "core.panel.tree"
        ]
    );
    let messages: Vec<(Option<usize>, &str)> = layout
        .problems
        .iter()
        .map(|p| (p.line, p.message.as_str()))
        .collect();
    let refused = |id: &str, view: &str| {
        format!("`{id}` is a `{view}` panel, which `phone.bottom` does not take: the phone's sheet has no pane to run it in, only `list` panels and the tree")
    };
    assert_eq!(
        messages,
        [
            (Some(2), refused("user.shell", "pane").as_str()),
            (Some(2), refused("user.site", "page").as_str()),
        ]
    );
}

/// The menus come from the defaults: every id they place names an item of a
/// kind its area takes, every submenu entry names an item, and every action
/// an entry runs is one of tmuxy's.
#[test]
fn the_shipped_menus_resolve_clean_to_known_actions() {
    let parsed = parse(DEFAULTS_TOML).unwrap();
    let layout = resolve(&[Layer {
        origin: Origin::Defaults,
        file: parsed.file,
        lines: parsed.lines,
    }]);
    assert_eq!(layout.problems, vec![]);
    for area in ["menu.app", "menu.pane", "menu.tab", "menu.selection"] {
        assert!(!layout.area(area).unwrap().is_empty(), "{area}");
    }
    let core: Vec<String> = core_actions().into_iter().map(|a| a.id).collect();
    for (id, item) in &layout.items {
        for entry in item.def.items.iter().flatten() {
            assert!(layout.items.contains_key(entry), "{id} holds {entry}");
        }
        if let Some(action) = item_action(id, item.kind, item.def.action.as_deref()) {
            assert!(core.contains(&action), "{id} runs {action}");
        }
    }
}

#[test]
fn a_run_request_is_comma_free_base64_json() {
    use base64::Engine;
    let args: serde_json::Map<String, serde_json::Value> =
        serde_json::from_value(serde_json::json!({ "layout": "a,b" })).unwrap();
    let request = run_request("core.layout.select", Some("%3"), &args, 7);
    let encoded = request.strip_prefix(RUN_REQUEST_PREFIX).unwrap();
    assert!(!encoded.contains(','));
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(encoded)
        .unwrap();
    let value: serde_json::Value = serde_json::from_slice(&decoded).unwrap();
    assert_eq!(
        value,
        serde_json::json!({
            "action": "core.layout.select",
            "paneId": "%3",
            "args": { "layout": "a,b" },
            "stamp": "7",
        })
    );
}

#[test]
fn ids_need_a_prefix_and_the_charset() {
    assert_eq!(id_problem("core.split-right"), None);
    assert_eq!(id_problem("my-plugin.run.2"), None);
    assert!(id_problem("split").is_some());
    assert!(id_problem(".split").is_some());
    assert!(id_problem("user.").is_some());
    assert!(id_problem("user.Split").is_some());
    assert!(id_problem("user.a_b").is_some());
}

/// The schema is generated from the types the parser reads into, and the
/// keys the parser accepts are those types' own; a checked-in copy is held
/// current (`UPDATE_GENERATED=1` rewrites it).
#[test]
fn the_schema_and_the_parser_name_the_same_keys() {
    let generated = schema();
    let parsed: serde_json::Value = serde_json::from_str(&generated).unwrap();
    let properties = &parsed["definitions"]["ItemDef"]["properties"];
    let mut from_schema: Vec<&str> = properties
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    let mut from_parser: Vec<&str> = ITEM_KEYS.iter().map(|(key, _)| *key).collect();
    from_schema.sort_unstable();
    from_parser.sort_unstable();
    assert_eq!(from_schema, from_parser);

    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("assets/ui.schema.json");
    if std::env::var_os("UPDATE_GENERATED").is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_default();
    assert!(
        committed == generated,
        "{} is stale: rewrite it with UPDATE_GENERATED=1 cargo test -p tmuxy-core ui_layout",
        path.display()
    );
}

#[test]
fn nearest_names_a_likely_typo_only() {
    let names = ["menu.app", "menu.pane", "status.left"];
    assert_eq!(nearest("menu.ap", names), Some("menu.app"));
    assert_eq!(nearest("status.lef", names), Some("status.left"));
    assert_eq!(nearest("sidebar", names), None);
}

/// A `text` reaches tmux as a format with tmuxy's separators between the
/// items: one holding a separator, a `#(`, or an `E:` or `T:` that expands a
/// pane's title or path again, is refused, so no layout runs a command.
#[test]
fn a_text_that_could_run_a_command_through_tmux_is_refused() {
    for text in [
        "#(date)",
        "#\u{241E}(date)",
        "#\u{241F}(date)",
        "#\u{241C}(date)",
        "#\u{241D}(date)",
        "#{E:pane_title}",
        "#{T:pane_current_path}",
        "#{T;=10:pane_current_path}",
    ] {
        let toml = format!("[items.\"user.t\"]\nkind = \"text\"\ntext = {text:?}\n");
        let found = problems(&toml);
        assert_eq!(found.len(), 1, "{text:?} {found:?}");
        assert!(
            found[0].1.starts_with("item `user.t`: `text` "),
            "{found:?}"
        );
    }
    for text in [
        "#{pane_current_command}",
        "#{?window_zoomed_flag,Z,}",
        "E: T:",
    ] {
        let toml = format!("[items.\"user.t\"]\nkind = \"text\"\ntext = {text:?}\n");
        assert_eq!(problems(&toml), vec![], "{text:?}");
    }
}
