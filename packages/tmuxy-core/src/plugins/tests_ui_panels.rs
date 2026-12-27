//! A plugin's `pane` and `page` sidebar panels: the check, what the install
//! gate is shown, and how each starts in its pane (`ui::panel_start`).

use std::path::Path;

use super::lockfile::{Entry, Lockfile};
use super::manifest;
use super::tests::{dirs_in, plugin_dir, scratch};
use super::ui::panel_start;

const VIEWS: &str = r#"[plugin]
api = 1
name = "views"
version = "1.0.0"

[ui.items."views.top"]
kind = "panel"
view = "pane"
title = "Top"
exec = ["bin/top", "-d", "1"]

[ui.items."views.site"]
kind = "panel"
title = "Site"
page = "pages/site.html"

[ui.areas."sidebar.right"]
add = ["views.top", "views.site"]
"#;

fn errors(text: &str) -> Vec<String> {
    manifest::parse(text)
        .unwrap_err()
        .into_iter()
        .map(|d| d.render("m.toml"))
        .collect()
}

#[test]
fn a_plugin_pane_and_page_panel_are_listed_with_what_the_layout_runs() {
    let m = manifest::parse(VIEWS).unwrap();
    let runs = m.ui_runs();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].item, "views.top");
    assert_eq!(runs[0].argv, ["bin/top", "-d", "1"]);
    let pages = m.ui_pages();
    assert_eq!(pages.len(), 1);
    assert_eq!(pages[0].item, "views.site");
    assert_eq!(pages[0].page, "pages/site.html");
    assert_eq!(pages[0].from, "ui");
    assert_eq!(m.ui_areas(), ["sidebar.right"]);
}

#[test]
fn a_plugin_panel_breaking_a_rule_is_refused_on_its_line() {
    let bad = format!(
        "{VIEWS}\n[ui.items.\"views.shell\"]\nkind = \"panel\"\nview = \"pane\"\n\
         [ui.items.\"views.up\"]\nkind = \"panel\"\npage = \"../site.html\"\n\
         [ui.items.\"views.abs\"]\nkind = \"panel\"\npage = \"/tmp/site.html\"\n\
         [ui.items.\"views.text\"]\nkind = \"panel\"\npage = \"notes.txt\"\n\
         [ui.items.\"views.bare\"]\nkind = \"panel\"\nview = \"page\"\n\
         [ui.items.\"views.tree\"]\nkind = \"panel\"\nview = \"builtin\"\n\
         [ui.items.\"views.out\"]\nkind = \"panel\"\nview = \"pane\"\nexec = [\"../bin/top\"]\n"
    );
    let found = errors(&bad);
    let at = |text: &str| bad.lines().position(|l| l == text).unwrap() + 1;
    let line = |needle: &str| {
        let e = found
            .iter()
            .find(|e| e.contains(needle))
            .unwrap_or_else(|| panic!("{needle}: {found:?}"));
        e.split(':').nth(1).unwrap().parse::<usize>().unwrap()
    };
    assert_eq!(
        line("`views.shell`: a plugin's `list` or `pane` panel runs its `exec`"),
        at("[ui.items.\"views.shell\"]")
    );
    assert_eq!(
        line("`views.up`: page: \"../site.html\" must be a path inside the plugin"),
        at("[ui.items.\"views.up\"]")
    );
    assert_eq!(
        line("`views.abs`: page: \"/tmp/site.html\" must be a path inside"),
        at("[ui.items.\"views.abs\"]")
    );
    assert_eq!(
        line("`views.text`: page: \"notes.txt\" is not an .html file"),
        at("[ui.items.\"views.text\"]")
    );
    assert_eq!(
        line("`views.bare`: a `page` panel names its `page` file"),
        at("[ui.items.\"views.bare\"]")
    );
    assert_eq!(
        line("`views.tree`: only tmuxy's own panels are `builtin`"),
        at("[ui.items.\"views.tree\"]")
    );
    assert_eq!(
        line("`views.out`: exec: command[0] \"../bin/top\" must stay inside"),
        at("[ui.items.\"views.out\"]")
    );
}

/// The `views` plugin, linked into `dirs`, with its program and its page.
fn install_views(base: &Path, dirs: &crate::paths::Layout) -> std::path::PathBuf {
    let dir = plugin_dir(base, VIEWS, &["bin/top"]);
    std::fs::create_dir_all(dir.join("pages")).unwrap();
    std::fs::write(dir.join("pages/site.html"), "<h1>site</h1>").unwrap();
    let mut lock = Lockfile::default();
    lock.upsert(Entry::from_path("views", &dir));
    lock.save(dirs).unwrap();
    dir
}

#[test]
fn a_plugin_panel_starts_from_its_own_manifest_and_only_while_installed() {
    let base = scratch("ui-panels");
    let dirs = dirs_in(&base);
    let dir = install_views(&base, &dirs);
    let root = dir.canonicalize().unwrap();

    let top = panel_start(&dirs, "views.top").unwrap();
    assert_eq!(top.cwd.canonicalize().unwrap(), root);
    assert_eq!(Path::new(&top.argv[0]), root.join("bin/top"));
    assert_eq!(top.argv[1..], ["-d", "1"]);
    let env = |key: &str| {
        top.env
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
    };
    assert_eq!(env("TMUXY_PLUGIN_NAME").as_deref(), Some("views"));
    let context: serde_json::Value =
        serde_json::from_str(&env("TMUXY_PLUGIN_CONTEXT_JSON").unwrap()).unwrap();
    assert_eq!(context["trigger"], "ui");
    assert_eq!(context["item"], "views.top");

    let site = panel_start(&dirs, "views.site").unwrap();
    assert_eq!(
        Path::new(&site.argv[0]),
        dirs.scripts().join("tmuxy-widget-preview")
    );
    assert_eq!(Path::new(&site.argv[1]), root.join("pages/site.html"));
    assert!(
        site.env.is_empty(),
        "the preview is tmuxy's, not the plugin's"
    );

    assert!(panel_start(&dirs, "views.nope").is_err());
    assert!(panel_start(&dirs, "other.top").is_err());

    // A page or program that leads out of the plugin starts nothing.
    let outside = base.join("outside.html");
    std::fs::write(&outside, "<h1>out</h1>").unwrap();
    std::fs::remove_file(dir.join("pages/site.html")).unwrap();
    std::os::unix::fs::symlink(&outside, dir.join("pages/site.html")).unwrap();
    let why = panel_start(&dirs, "views.site").unwrap_err();
    assert!(why.contains("resolves outside the plugin"), "{why}");
    std::fs::remove_file(dir.join("bin/top")).unwrap();
    std::os::unix::fs::symlink("/bin/sh", dir.join("bin/top")).unwrap();
    let why = panel_start(&dirs, "views.top").unwrap_err();
    assert!(why.contains("outside the plugin"), "{why}");

    // Removed: no panel of it starts, a restored pick included.
    Lockfile::default().save(&dirs).unwrap();
    assert!(panel_start(&dirs, "views.top").is_err());
    let after = super::ui::load(&dirs);
    assert!(!after.layout.items.contains_key("views.top"));
    std::fs::remove_dir_all(base).unwrap();
}

const BOARD: &str = r#"[plugin]
api = 1
name = "board"
version = "1.0.0"

[ui.items."board.tasks"]
kind = "panel"
view = "page"
page = "pages/board.html"
data = "live/tasks.json"
"#;

#[test]
fn a_page_panel_starts_on_its_data_file_in_the_plugins_state_dir() {
    use std::os::unix::fs::PermissionsExt;
    let base = scratch("ui-panel-data");
    let dirs = dirs_in(&base);
    let dir = plugin_dir(&base, BOARD, &[]);
    std::fs::create_dir_all(dir.join("pages")).unwrap();
    std::fs::write(dir.join("pages/board.html"), "<h1>board</h1>").unwrap();
    let mut lock = Lockfile::default();
    lock.upsert(Entry::from_path("board", &dir));
    lock.save(&dirs).unwrap();

    let pages = manifest::parse(BOARD).unwrap().ui_pages();
    assert_eq!(pages[0].data.as_deref(), Some("live/tasks.json"));

    // The file is not there yet: the plugin writes it later. Its folders are.
    let run = panel_start(&dirs, "board.tasks").unwrap();
    let state = dirs.plugin_state("board").canonicalize().unwrap();
    let page = dir.canonicalize().unwrap().join("pages/board.html");
    assert_eq!(
        run.argv,
        [
            dirs.scripts()
                .join("tmuxy-widget-preview")
                .display()
                .to_string(),
            "--data".to_string(),
            state.join("live/tasks.json").display().to_string(),
            page.display().to_string(),
        ]
    );
    assert!(!state.join("live/tasks.json").exists());
    for made in [state.clone(), state.join("live")] {
        let mode = std::fs::metadata(&made).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o700, "{}", made.display());
    }
    // Started again, with the folders there: the same answer.
    assert_eq!(panel_start(&dirs, "board.tasks").unwrap().argv, run.argv);

    // A folder that leads out of the state dir starts nothing, and nothing
    // is made where it leads.
    let outside = base.join("outside");
    std::fs::create_dir(&outside).unwrap();
    std::fs::remove_dir(state.join("live")).unwrap();
    std::os::unix::fs::symlink(&outside, state.join("live")).unwrap();
    let why = panel_start(&dirs, "board.tasks").unwrap_err();
    assert!(why.contains("leads out of the plugin's state dir"), "{why}");
    assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 0);
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn a_data_key_breaking_a_rule_is_refused_on_its_line() {
    let page = "kind = \"panel\"\npage = \"pages/board.html\"";
    let bad = format!(
        "{BOARD}\n[ui.items.\"board.abs\"]\n{page}\ndata = \"/tmp/tasks.json\"\n\
         [ui.items.\"board.up\"]\n{page}\ndata = \"../tasks.json\"\n\
         [ui.items.\"board.hidden\"]\n{page}\ndata = \"live/.tasks.json\"\n\
         [ui.items.\"board.text\"]\n{page}\ndata = \"tasks.txt\"\n\
         [ui.items.\"board.upper\"]\n{page}\ndata = \"TASKS.JSON\"\n\
         [ui.items.\"board.top\"]\nkind = \"panel\"\nview = \"pane\"\nexec = [\"bin/top\"]\ndata = \"tasks.json\"\n\
         [ui.items.\"board.rows\"]\nkind = \"panel\"\nview = \"list\"\nexec = [\"bin/top\"]\ndata = \"tasks.json\"\n\
         [ui.items.\"board.clock\"]\nkind = \"exec\"\nexec = [\"bin/top\"]\ndata = \"tasks.json\"\n"
    );
    let found = errors(&bad);
    let at = |text: &str| bad.lines().position(|l| l == text).unwrap() + 1;
    let line = |needle: &str| {
        let e = found
            .iter()
            .find(|e| e.contains(needle))
            .unwrap_or_else(|| panic!("{needle}: {found:?}"));
        e.split(':').nth(1).unwrap().parse::<usize>().unwrap()
    };
    let inside = "must be a path inside the plugin's state dir";
    assert_eq!(
        line(&format!("`board.abs`: data: \"/tmp/tasks.json\" {inside}")),
        at("[ui.items.\"board.abs\"]")
    );
    assert_eq!(
        line(&format!("`board.up`: data: \"../tasks.json\" {inside}")),
        at("[ui.items.\"board.up\"]")
    );
    assert_eq!(
        line(&format!(
            "`board.hidden`: data: \"live/.tasks.json\" {inside}"
        )),
        at("[ui.items.\"board.hidden\"]")
    );
    assert_eq!(
        line("`board.text`: data: \"tasks.txt\" is not a .json file"),
        at("[ui.items.\"board.text\"]")
    );
    for (id, section) in [
        ("board.top", "[ui.items.\"board.top\"]"),
        ("board.rows", "[ui.items.\"board.rows\"]"),
        ("board.clock", "[ui.items.\"board.clock\"]"),
    ] {
        assert_eq!(
            line(&format!("`{id}`: `data` is a `page` panel's key")),
            at(section)
        );
    }
    assert!(
        !found
            .iter()
            .any(|e| e.contains("board.upper") || e.contains("board.tasks")),
        "{found:?}"
    );
}
