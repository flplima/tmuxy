//! A manifest's `[ui]` and `[[presets]]`: validation, the plugin layer in
//! the merge, a preset applied, dry-run and exported.

use std::path::Path;

use super::lockfile::{Entry, Lockfile};
use super::manifest;
use super::presets;
use super::registry::Registry;
use super::tests::{dirs_in, plugin_dir, scratch};
use super::ui::{layers_of, plugin_run};
use crate::paths::{Layout, UI_FILE};
use crate::ui_layout::{self, Origin};

const CLOCK: &str = r#"[plugin]
api = 1
name = "clock"
version = "1.0.0"

[[actions]]
id = "open"
title = "Open"
command = ["bin/open"]

[ui.items."clock.time"]
kind = "exec"
title = "Time"
exec = ["bin/time", "--short"]
interval = 10

[ui.items."clock.open"]
kind = "action"
action = "clock.open"

[ui.areas."status.right"]
add = [{ id = "clock.time", first = true }]

[ui.areas."menu.pane"]
add = ["clock.open"]

[[presets]]
id = "compact"
title = "Compact"
file = "presets/compact.toml"
theme = "nord"
"#;

const COMPACT: &str = r#"[areas."status.right"]
items = ["clock.big", "core.status.session"]

[areas."status.left"]
items = []

[items."clock.big"]
kind = "exec"
exec = ["bin/time"]

[items."core.status.host"]
title = "Host"
"#;

fn errors(text: &str) -> Vec<String> {
    manifest::parse(text)
        .unwrap_err()
        .into_iter()
        .map(|d| d.render("m.toml"))
        .collect()
}

#[test]
fn a_ui_table_parses_and_names_what_it_runs_and_where() {
    let m = manifest::parse(CLOCK).unwrap();
    let ui = m.ui.as_ref().unwrap();
    assert_eq!(ui.file.items.len(), 2);
    assert_eq!(m.ui_areas(), ["menu.pane", "status.right"]);
    let runs = m.ui_runs();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].item, "clock.time");
    assert_eq!(runs[0].argv, ["bin/time", "--short"]);
    assert_eq!(runs[0].from, "ui");
    assert!(m.capabilities().contains(&"ui"));
    assert!(m.capabilities().contains(&"presets"));
}

#[test]
fn a_ui_table_breaking_a_rule_is_refused_on_its_line() {
    let bad = CLOCK.replace("[[presets]]", "[ignored]").replace(
        "[ui.areas.\"menu.pane\"]\nadd = [\"clock.open\"]",
        "[ui.areas.\"menu.pane\"]\nadd = [\"core.pane.close\"]\nhide = [\"core.pane.split\"]\n\
         [ui.areas.\"status.rigth\"]\nadd = [\"clock.time\"]\n\
         [ui.items.\"other.x\"]\nkind = \"text\"\ntext = \"x\"\n\
         [ui.items.\"clock.abs\"]\nkind = \"exec\"\nexec = [\"/bin/date\"]\n\
         [ui.items.\"clock.mine\"]\nkind = \"builtin\"\n\
         [ui.items.\"clock.nope\"]\nkind = \"action\"\naction = \"clock.nope\"",
    );
    let found = errors(&bad);
    let has = |needle: &str| found.iter().any(|e| e.contains(needle));
    assert!(has("unknown key `ignored`") || has("ignored"), "{found:?}");
    let bad = bad.replace("[ignored]\n", "");
    let found = errors(&bad);
    let has = |needle: &str| found.iter().find(|e| e.contains(needle)).cloned();
    let line = |needle: &str| {
        let e = has(needle).unwrap_or_else(|| panic!("{needle}: {found:?}"));
        e.split(':').nth(1).unwrap().parse::<usize>().unwrap()
    };
    let at = |text: &str| bad.lines().position(|l| l.starts_with(text)).unwrap() + 1;
    assert_eq!(
        line("`core.pane.close` is not one of"),
        at("add = [\"core.pane.close\"]")
    );
    assert_eq!(line("a plugin hides nothing"), at("hide ="));
    assert_eq!(
        line("did you mean `status.right`"),
        at("[ui.areas.\"status.rigth\"]")
    );
    assert_eq!(
        line("`other.x`: a plugin defines `clock.` items only"),
        at("[ui.items.\"other.x\"]")
    );
    assert_eq!(line("`clock.abs`: exec:"), at("[ui.items.\"clock.abs\"]"));
    assert!(has("`clock.mine`: only tmuxy's own items are `builtin`").is_some());
    assert!(has("`clock.nope`: its `action` names no [[actions]]").is_some());
}

#[test]
fn a_plugin_layer_sits_between_the_defaults_and_the_state() {
    let m = manifest::parse(&CLOCK.replace("[[presets]]\nid = \"compact\"\ntitle = \"Compact\"\nfile = \"presets/compact.toml\"\ntheme = \"nord\"\n", "")).unwrap();
    let plugin = ui_layout::Layer {
        origin: Origin::plugin("clock"),
        file: m.ui_layer(),
        lines: m.ui.unwrap().lines,
    };
    let defaults = ui_layout::parse(ui_layout::DEFAULTS_TOML).unwrap();
    let defaults = ui_layout::Layer {
        origin: Origin::Defaults,
        file: defaults.file,
        lines: defaults.lines,
    };
    let resolved = ui_layout::resolve(&[defaults.clone(), plugin.clone()]);
    let right: Vec<&str> = resolved
        .area("status.right")
        .unwrap()
        .iter()
        .map(|p| p.id.as_str())
        .collect();
    assert_eq!(right[0], "clock.time", "placed first, as it asked");
    assert_eq!(
        resolved.items["clock.time"].defined_by.plugin_name(),
        Some("clock")
    );
    assert_eq!(
        resolved.items["clock.time"].defined_by.label(),
        "plugin clock"
    );

    // The user hides it; without the plugin, a placement of it is reported.
    let user = ui_layout::parse("[areas.\"status.right\"]\nhide = [\"clock.time\"]\n").unwrap();
    let user = ui_layout::Layer {
        origin: Origin::User,
        file: user.file,
        lines: user.lines,
    };
    let hidden = ui_layout::resolve(&[defaults.clone(), plugin, user]);
    assert!(hidden.areas_of("clock.time").is_empty());
    let placed = ui_layout::parse("[areas.\"status.left\"]\nadd = [\"clock.time\"]\n").unwrap();
    let placed = ui_layout::Layer {
        origin: Origin::User,
        file: placed.file,
        lines: placed.lines,
    };
    let gone = ui_layout::resolve(&[defaults, placed]);
    assert!(
        gone.problems.iter().any(
            |p| p.message.contains("plugin `clock` is not installed here") && p.line == Some(2)
        ),
        "{:?}",
        gone.problems
    );
}

/// A linked `clock` plugin, its preset file and programs, in `dirs`.
fn install_clock(base: &Path, dirs: &Layout) {
    let dir = plugin_dir(base, CLOCK, &["bin/open", "bin/time"]);
    std::fs::create_dir_all(dir.join("presets")).unwrap();
    std::fs::write(dir.join("presets/compact.toml"), COMPACT).unwrap();
    let mut lock = Lockfile::default();
    lock.upsert(Entry::from_path("clock", &dir));
    lock.save(dirs).unwrap();
}

#[test]
fn an_installed_plugin_adds_its_items_and_runs_them_in_its_directory() {
    let base = scratch("ui-layer");
    let dirs = dirs_in(&base);
    install_clock(&base, &dirs);
    let registry = Registry::load(&dirs).unwrap();
    let m = &registry.get("clock").unwrap().manifest;
    assert_eq!(m.ui_runs().len(), 2, "the preset's exec is listed too");
    let loaded = super::ui::load(&dirs);
    assert_eq!(loaded.layout.areas_of("clock.time"), ["status.right"]);
    assert_eq!(loaded.layout.areas_of("clock.open"), ["menu.pane"]);
    assert!(
        loaded.layout.items.contains_key("clock.big"),
        "a preset's item is defined"
    );
    assert!(
        loaded.layout.areas_of("clock.big").is_empty(),
        "and placed by no one yet"
    );

    let run = plugin_run(
        &dirs,
        &registry,
        "clock.time",
        &["bin/time".into(), "--short".into()],
    )
    .unwrap()
    .unwrap();
    assert_eq!(run.cwd, registry.get("clock").unwrap().root);
    assert!(run.argv[0].ends_with("bin/time") && Path::new(&run.argv[0]).is_absolute());
    assert_eq!(run.argv[1], "--short");
    let env = |key: &str| {
        run.env
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
    };
    assert_eq!(env("TMUXY_PLUGIN_NAME").as_deref(), Some("clock"));
    let context: serde_json::Value =
        serde_json::from_str(&env("TMUXY_PLUGIN_CONTEXT_JSON").unwrap()).unwrap();
    assert_eq!(context["trigger"], "ui");
    assert_eq!(context["item"], "clock.time");
    assert!(
        plugin_run(&dirs, &registry, "clock.x", &["bin/missing".into()])
            .unwrap()
            .is_err()
    );
    assert!(plugin_run(&dirs, &registry, "nobody.x", &["bin/x".into()]).is_none());

    // Removed: its items go, and so does its layer.
    Lockfile::default().save(&dirs).unwrap();
    let after = super::ui::load(&dirs);
    assert!(!after.layout.items.contains_key("clock.time"));
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn a_preset_plans_applies_and_leaves_what_ui_toml_pins() {
    let base = scratch("preset");
    let dirs = dirs_in(&base);
    install_clock(&base, &dirs);
    std::fs::write(
        dirs.path(&UI_FILE),
        "[areas.\"status.left\"]\nitems = [\"core.status.hints\"]\n",
    )
    .unwrap();
    let registry = Registry::load(&dirs).unwrap();
    let chosen = presets::find(&registry, "clock:compact").unwrap();
    assert!(presets::find(&registry, "clock:nope").is_err());
    assert!(presets::find(&registry, "nope").is_err());
    let layers = layers_of(&registry);

    let plan = presets::plan(&dirs, &layers, &registry, chosen);
    assert_eq!(plan.theme.as_deref(), Some("nord"));
    assert_eq!(plan.pinned, ["the list of `status.left`"]);
    let right = plan
        .areas
        .iter()
        .find(|c| c.area == "status.right")
        .unwrap();
    assert_eq!(right.before[0], "clock.time");
    assert_eq!(right.after, ["clock.big", "core.status.session"]);
    assert!(
        plan.areas.iter().all(|c| c.area != "status.left"),
        "pinned, untouched"
    );
    assert!(
        !plan.state.items.contains_key("clock.big"),
        "defined by the plugin layer"
    );
    assert!(plan.state.items.contains_key("core.status.host"));
    assert!(
        super::ui::load(&dirs)
            .layout
            .areas_of("clock.big")
            .is_empty(),
        "a plan writes nothing"
    );

    presets::apply(&dirs, &plan).unwrap();
    let now = super::ui::load(&dirs).layout;
    assert_eq!(now.areas_of("clock.big"), ["status.right"]);
    assert_eq!(
        now.items["core.status.host"].def.title.as_deref(),
        Some("Host")
    );
    assert_eq!(
        crate::session::read_managed_state_in(&dirs)
            .theme
            .as_deref(),
        Some("nord")
    );

    // Exported, the look comes back as a plugin that passes its own check,
    // and applying its preset changes nothing.
    std::fs::write(dirs.path(&UI_FILE), "").unwrap();
    let out = presets::export(&dirs, &registry, "mine", &base).unwrap();
    assert_eq!(out.theme.as_deref(), Some("nord"));
    assert!(
        out.notes.iter().any(|n| n.contains("\"clock\" is linked")),
        "{:?}",
        out.notes
    );
    let exported = manifest::Manifest::load(&out.dir).unwrap();
    assert_eq!(exported.presets[0].theme.as_deref(), Some("nord"));
    let layout = exported.presets[0].layout.as_ref().unwrap();
    assert_eq!(
        layout.areas["status.right"].items.as_deref(),
        Some(&["clock.big".to_string(), "core.status.session".to_string()][..])
    );
    assert!(
        !layout.areas.contains_key("menu.app"),
        "the defaults are left out"
    );
    assert!(
        presets::export(&dirs, &registry, "mine", &base).is_err(),
        "never over a dir"
    );
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn an_exported_exec_item_brings_its_program_inside() {
    let base = scratch("export-exec");
    let dirs = dirs_in(&base);
    std::fs::create_dir_all(&dirs.config).unwrap();
    std::fs::write(dirs.config.join("bat.sh"), "#!/bin/sh\necho 80%\n").unwrap();
    std::fs::write(
        dirs.path(&UI_FILE),
        "[areas.\"status.right\"]\nadd = [\"user.bat\", \"user.day\"]\n\
         [items.\"user.bat\"]\nkind = \"exec\"\nexec = [\"./bat.sh\", \"-s\"]\n\
         [items.\"user.day\"]\nkind = \"exec\"\nexec = [\"date\", \"+%A it's\"]\n",
    )
    .unwrap();
    let out = presets::export(&dirs, &Registry::default(), "bat", &base).unwrap();
    let m = manifest::Manifest::load(&out.dir).unwrap();
    let runs = m.ui_runs();
    let argv = |item: &str| runs.iter().find(|r| r.item == item).unwrap().argv.clone();
    assert_eq!(argv("bat.bat"), ["bat.sh", "-s"]);
    assert_eq!(argv("bat.day"), ["bin/bat-day"]);
    let wrapper = std::fs::read_to_string(out.dir.join("bin/bat-day")).unwrap();
    assert_eq!(wrapper, "#!/bin/sh\nexec 'date' '+%A it'\\''s' \"$@\"\n");
    for run in &runs {
        super::registry::resolve_command(&out.dir, &run.argv).unwrap();
    }
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn a_new_preset_plugin_passes_its_own_check() {
    let base = scratch("new-preset");
    let dir = super::scaffold::create(&base, "dusk", true).unwrap();
    let m = manifest::Manifest::load(&dir).unwrap();
    assert_eq!(m.presets[0].id, "dusk");
    #[cfg(unix)]
    super::tests_invoke::assert_own_tests_pass(&dir);
    assert_eq!(m.preset_theme(&m.presets[0]).as_deref(), Some("dusk__dusk"));
    for run in m.ui_runs() {
        super::registry::resolve_command(&dir, &run.argv).unwrap();
    }
    let css = std::fs::read_to_string(dir.join("themes/dusk.css")).unwrap();
    assert_eq!(super::theme_contract::selector_warnings(&css), vec![]);
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn every_built_in_preset_parses_clean_and_places_only_core_items() {
    let defaults = ui_layout::parse(ui_layout::DEFAULTS_TOML).unwrap().file;
    let names: Vec<&str> = presets::builtin::sources().map(|(id, _)| id).collect();
    assert_eq!(names, ["minimal", "tmux-classic", "cockpit"]);
    for (id, text) in presets::builtin::sources() {
        let parsed = ui_layout::parse(text).unwrap();
        assert!(parsed.problems.is_empty(), "{id}: {:?}", parsed.problems);
        assert!(parsed.file.items.is_empty(), "{id} defines no item");
        for (area, patch) in &parsed.file.areas {
            for named in ui_layout::named_ids(patch) {
                let item = defaults.items.get(named);
                let kind = item.and_then(|def| def.kind);
                let takes = ui_layout::find_area(area).unwrap().takes;
                assert!(
                    kind.is_some_and(|k| takes.contains(&k)),
                    "{id}: `{named}` in `{area}`"
                );
            }
        }
    }
    let registry = Registry::default();
    let chosen = presets::find(&registry, "core:cockpit").unwrap();
    assert_eq!(chosen.owner, "core");
    assert!(presets::find(&registry, "core:nope").is_err());
}
