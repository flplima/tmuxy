use std::sync::{Arc, Mutex};

use proptest::prelude::*;

use super::*;
use crate::plugins::manifest;
use crate::plugins::tests::{dirs_in, scratch};

/// Built from `crate::layout::main_column`.
const MODULE: &[u8] =
    include_bytes!("../../../../tests/fixtures/plugins/e2e-layout/main-column.wasm");
const FIXTURE: &str =
    include_str!("../../../../tests/fixtures/plugins/e2e-layout/tmuxy-plugin.toml");

const TWO: &str = "0000,80x24,0,0{40x24,0,0,1,39x24,41,0,2}";

/// A module whose `tmuxy_layout` is `body`, with `answer` at 1024.
fn module(answer: &str, body: &str) -> Vec<u8> {
    let data = answer.replace('"', "\\\"");
    let text = format!(
        r#"(module (memory (export "memory") 2) (data (i32.const 1024) "{data}")
           (func (export "tmuxy_alloc") (param i32) (result i32) (i32.const 4096))
           (func (export "tmuxy_layout") (param i32 i32) (result i64) {body}))"#
    );
    wat::parse_str(text).unwrap()
}

fn answers(answer: &str) -> Vec<u8> {
    let at = (1024u64 << 32) | answer.len() as u64;
    module(answer, &format!("(i64.const {at})"))
}

/// The layout, and what it said each time it was turned off.
fn layout(wasm: &[u8]) -> (PluginLayout, Arc<Mutex<Vec<String>>>) {
    let said = Arc::new(Mutex::new(Vec::new()));
    let log = {
        let said = said.clone();
        move |why: &str| said.lock().unwrap().push(why.to_string())
    };
    let module = LayoutModule::new(wasm).unwrap();
    let settings = Settings::default();
    (PluginLayout::new(module, settings, Box::new(log)), said)
}

#[test]
fn a_layout_that_breaks_is_off_after_one_line_in_the_log() {
    let answered = |body: &str| answers(&format!(r#"{{"layout":"{body}"}}"#));
    for (what, wasm, why) in [
        ("traps", module("", "unreachable"), "unreachable"),
        (
            "never returns",
            module("", "(loop (br 0)) unreachable"),
            "fuel",
        ),
        (
            "answers past its memory",
            module("", "(i64.const 0x7fffffff00000010)"),
            "out of bounds",
        ),
        (
            "answers at great length",
            module("", "(i64.const 0x0000040000100000)"),
            "bytes long",
        ),
        ("answers no JSON", answers("hello"), "its answer is not one"),
        (
            "answers no layout",
            answered("tiled; kill-server"),
            "not a layout",
        ),
        (
            "loses a pane",
            answered("80x24,0,0,1"),
            "does not hold the window's panes",
        ),
        (
            "leaves a hole",
            answered("80x24,0,0{40x24,0,0,1,30x24,41,0,2}"),
            "do not fill the 80x24 window",
        ),
        (
            "answers for another size",
            answered("90x24,0,0{40x24,0,0,1,49x24,41,0,2}"),
            "do not fill the 80x24 window",
        ),
        (
            "never settles",
            answered("80x24,0,0{40x24,0,0,1,39x24,41,0,2}"),
            "does not settle",
        ),
    ] {
        let (layout, said) = layout(&wasm);
        assert_eq!(layout.arrange(TWO, 1, None), None, "{what}");
        assert_eq!(layout.arrange(TWO, 2, None), None, "{what}");
        let said = said.lock().unwrap();
        assert_eq!(said.len(), 1, "{what}: {said:?}");
        assert!(said[0].contains(why), "{what}: {said:?}");
    }
}

/// Three panes stacked take five rows: at three, no answer may be right. The
/// tab stays as tmux has it, and the layout is asked again once there is room.
#[test]
fn a_window_too_small_for_its_panes_does_not_turn_the_layout_off() {
    let three = "0000,80x24,0,0[80x8,0,0,1,80x7,0,9,2,80x7,0,17,3]";
    let (layout, said) = layout(MODULE);
    assert_eq!(layout.arrange(three, 1, Some((80, 3))), None);
    assert_eq!(said.lock().unwrap().as_slice(), [] as [String; 0]);
    assert!(layout.arrange(three, 1, Some((80, 24))).is_some());

    // With room for them, a bad answer is the module's own.
    let holed = answers(r#"{"layout":"80x9,0,0{40x9,0,0,1,30x9,41,0,2}"}"#);
    let (layout, said) = self::layout(&holed);
    assert_eq!(layout.arrange(TWO, 1, Some((80, 9))), None);
    assert_eq!(said.lock().unwrap().len(), 1);
}

#[test]
fn a_drawing_that_leaves_the_grid_or_names_another_pane_turns_the_layout_off() {
    let slot = |over: &str, along: &str| {
        format!(r#"{{"slots":[{{"place":0,"over":{over},"along":{along},"edge":"top"}}]}}"#)
    };
    let cells = r#"{"x":0,"y":0,"width":80,"height":2}"#;
    let wide = r#"{"x":1,"y":0,"width":80,"height":2}"#;
    for (drawing, why) in [
        (r#"{"looks":{"1":{"opacity":7}}}"#.to_string(), "pane 1 off"),
        (
            r#"{"looks":{"1":{"at":{"x":0,"y":-1}}}}"#.into(),
            "pane 1 off",
        ),
        (
            format!(r#"{{"looks":{{"2":{{"box":{wide}}}}}}}"#),
            "pane 2 off",
        ),
        (
            r#"{"looks":{"2":{"inset":{"left":9000}}}}"#.into(),
            "pane 2 off",
        ),
        (r#"{"looks":{"9":{}}}"#.into(), "pane 9, which"),
        (r#"{"drags":[{"panes":[9]}]}"#.into(), "pane 9, which"),
        (slot(wide, "[1]"), "slot 0 is not on the grid"),
        (slot(cells, "[]"), "slot 0 is not on the grid"),
        (slot(cells, "[9]"), "pane 9, which"),
        (
            r#"{"motion":{"ms":60000,"curve":[0,0,1,1]}}"#.into(),
            "its motion",
        ),
        (
            r#"{"motion":{"ms":100,"curve":[2,0,1,1]}}"#.into(),
            "its motion",
        ),
    ] {
        let (layout, said) = layout(&answers(&format!(r#"{{"drawing":{drawing}}}"#)));
        assert_eq!(layout.draw(TWO, 1), None, "{drawing}");
        let said = said.lock().unwrap();
        assert!(
            said.len() == 1 && said[0].contains(why),
            "{drawing}: {said:?}"
        );
    }
    let (layout, said) = layout(&answers(&format!(
        r#"{{"drawing":{{"looks":{{"1":{{"box":{cells},"card":true}}}}}}}}"#
    )));
    let drawn = layout.draw(TWO, 1).expect("a drawing");
    assert!(drawn.looks[&1].card);
    assert!(said.lock().unwrap().is_empty());
}

#[test]
fn a_window_is_made_only_so_much_taller() {
    let (ok, _) = layout(&answers(r#"{"rows":6}"#));
    assert_eq!(ok.extra_rows(TWO, 1), 6);
    assert_eq!(ok.extra_rows_on(TWO, 1, 40), 6);
    let (greedy, said) = layout(&answers(r#"{"rows":4000000000}"#));
    assert_eq!(greedy.extra_rows(TWO, 1), 0);
    assert_eq!(said.lock().unwrap().len(), 1);
}

#[test]
fn a_module_that_reaches_out_or_lacks_a_part_does_not_load() {
    let load = |text: &str| LayoutModule::new(&wat::parse_str(text).unwrap()).unwrap_err();
    let reaches = load(r#"(module (import "env" "open" (func)))"#);
    assert!(reaches.contains("it imports env.open"), "{reaches}");
    assert!(load("(module)").contains("does not export"));
    let greedy = load(r#"(module (memory (export "memory") 1000))"#);
    assert!(greedy.contains("memory"), "{greedy}");
    let starts = load("(module (func $f) (start $f))");
    assert!(starts.contains("start"), "{starts}");
    assert!(LayoutModule::new(b"#!/bin/sh").is_err());
}

#[test]
fn every_installed_layout_is_there_by_its_plugins_name_and_a_bad_file_is_in_the_log() {
    let tmp = scratch("layouts");
    let dirs = dirs_in(&tmp);
    std::fs::create_dir_all(&dirs.config).unwrap();
    let text = FIXTURE.replace("e2e-layout", "user")
        + "[[layouts]]\nid = \"broken\"\ntitle = \"Broken\"\nfile = \"broken.wasm\"\n";
    std::fs::write(dirs.user_plugin_manifest(), text).unwrap();
    std::fs::write(dirs.config.join("main-column.wasm"), MODULE).unwrap();
    std::fs::write(dirs.config.join("broken.wasm"), "not wasm").unwrap();

    let registry = Registry::load(&dirs).unwrap();
    let layouts = load(&dirs, &registry);
    assert_eq!(layouts.names().collect::<Vec<_>>(), ["user.main-column"]);
    let of = |name| layouts.of(Some(name), false);
    let shape = of("user.main-column").unwrap().arrange(TWO, 2, None);
    assert_eq!(
        crate::layout::parse(&shape.unwrap()).unwrap().panes(),
        [2, 1]
    );
    assert!(of("user.broken").is_none());
    let log = std::fs::read_to_string(crate::plugins::log::path(&dirs, "user")).unwrap();
    assert!(log.contains("layout user.broken is off"), "{log}");

    // The inventory moves when a module's bytes do.
    let rev = |registry| {
        crate::plugins::inventory::encode(&crate::plugins::inventory::build(&dirs, registry)).1
    };
    let before = rev(&registry);
    std::fs::write(dirs.config.join("broken.wasm"), "still not wasm").unwrap();
    assert_ne!(before, rev(&registry));
}

#[test]
fn a_layout_is_told_its_plugins_settings_but_the_secrets_and_a_change_is_read_again() {
    let tmp = scratch("layout-settings");
    let dirs = dirs_in(&tmp);
    std::fs::create_dir_all(&dirs.config).unwrap();
    let setting = |key: &str, rest: &str| format!("[[settings]]\nkey = \"{key}\"\n{rest}\n");
    let text = FIXTURE.replace("e2e-layout", "user")
        + &setting("animation_ms", "type = \"int\"\ndefault = 200")
        + &setting("token", "type = \"string\"\nsecret = true");
    std::fs::write(dirs.user_plugin_manifest(), text).unwrap();
    std::fs::write(dirs.config.join("main-column.wasm"), MODULE).unwrap();
    let registry = Registry::load(&dirs).unwrap();
    let plugin = registry.require("user").unwrap();

    let told = |ms| {
        let ms = ("animation_ms".to_string(), tmuxy_layout::Setting::Int(ms));
        Settings::from([ms])
    };
    let rev =
        || crate::plugins::inventory::encode(&crate::plugins::inventory::build(&dirs, &registry)).1;
    assert_eq!(
        crate::plugins::settings::for_layouts(&dirs, plugin),
        told(200)
    );
    let before = rev();
    crate::plugins::settings::set(&dirs, plugin, "token", "hush").unwrap();
    assert_eq!(
        crate::plugins::settings::for_layouts(&dirs, plugin),
        told(200)
    );
    assert_eq!(rev(), before);
    crate::plugins::settings::set(&dirs, plugin, "animation_ms", "0").unwrap();
    assert_eq!(
        crate::plugins::settings::for_layouts(&dirs, plugin),
        told(0)
    );
    assert_ne!(rev(), before);
}

#[test]
fn a_bad_entry_is_an_error_on_its_line() {
    let errors = |from: &str, to: &str| {
        let bad = manifest::parse(&FIXTURE.replace(from, to)).unwrap_err();
        assert_eq!(bad.len(), 1, "{bad:?}");
        bad[0].render("m.toml")
    };
    let file = errors("\"main-column.wasm\"", "\"../main-column.wasm\"");
    assert!(file.starts_with("m.toml:10:"), "{file}");
    assert!(file.contains("a .wasm file inside the plugin"), "{file}");
    assert!(errors("\"main-column\"", "\"Main Column\"").contains("malformed"));
    assert!(errors("title = \"Main and column\"", "title = \"\"").contains("title"));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    /// The checked-in module is the example as it is now: rebuild it with
    /// bin/build-example-layout when this fails.
    #[test]
    fn the_fixtures_module_answers_as_its_source_does(
        count in 1u32..7, cols in 3u32..200, rows in 4u32..80, active in 0u32..7,
        size in proptest::option::of((20u32..200, 16u32..80)),
    ) {
        let height = rows.max(2 * count);
        let mut y = 0;
        let cells: Vec<String> = (0..count).map(|k| {
            let h = (height + 1) / count - 1 + if k == count - 1 { (height + 1) % count } else { 0 };
            let cell = format!("{cols}x{h},0,{y},{k}");
            y += h + 1;
            cell
        }).collect();
        let layout = if count == 1 {
            format!("{cols}x{height},0,0,0")
        } else {
            format!("{cols}x{height},0,0[{}]", cells.join(","))
        };
        let (module, said) = layout_of_fixture();
        let source = crate::layout::main_column::MainColumn;
        prop_assert_eq!(
            module.arrange(&layout, active, size),
            source.arrange(&layout, active, size)
        );
        let shaped = source.arrange(&layout, active, None).unwrap_or(layout);
        prop_assert_eq!(module.draw(&shaped, active), source.draw(&shaped, active));
        for place in 0..count as usize {
            prop_assert_eq!(
                module.land(&shaped, active, 1, place),
                source.land(&shaped, active, 1, place)
            );
        }
        prop_assert!(said.lock().unwrap().is_empty(), "{:?}", said.lock().unwrap());
    }
}

fn layout_of_fixture() -> (PluginLayout, Arc<Mutex<Vec<String>>>) {
    layout(MODULE)
}
