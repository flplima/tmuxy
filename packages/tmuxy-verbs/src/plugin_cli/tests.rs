use super::gate::{self, Answer, Subject};
use super::install::admissible;
use super::*;
use tmuxy_core::plugins::manifest::Manifest;
use tmuxy_core::plugins::RESERVED_VERBS;

const MANIFEST: &str = r#"
[plugin]
api = 1
name = "devtools"
version = "1.0.0"
requires = ["definitely-not-on-path-xyz"]

[[actions]]
id = "open"
title = "Open DevTools"
menu = "pane"
surface = "popup"
command = ["bin/open"]

[[cli]]
verb = "devtools"
command = ["bin/cli"]
"#;

fn parsed(text: &str) -> Manifest {
    tmuxy_core::plugins::manifest::parse(text).unwrap()
}

#[test]
fn the_gate_shows_every_capability_and_the_warning() {
    let m = parsed(MANIFEST);
    let sha = "0123456789abcdef0123456789abcdef01234567";
    let text = gate::render(
        &Subject {
            manifest: &m,
            source: "someone/tmuxy-devtools",
            sha: Some(sha),
            previous: None,
        },
        false,
    );
    assert!(text.contains("Install plugin devtools 1.0.0"), "{text}");
    assert!(text.contains(sha), "{text}");
    assert!(text.contains("run unsandboxed as your user"), "{text}");
    assert!(
        text.contains("open \"Open DevTools\" (popup, pane menu): bin/open"),
        "{text}"
    );
    assert!(text.contains("tmuxy plugin devtools: bin/cli"), "{text}");
    assert!(
        text.contains("definitely-not-on-path-xyz (not on PATH)"),
        "{text}"
    );
}

#[test]
fn an_update_lists_what_changes() {
    let old = parsed(MANIFEST);
    let new = parsed(
        &MANIFEST
            .replace("surface = \"popup\"", "surface = \"tab\"")
            .replace("verb = \"devtools\"", "verb = \"dt\""),
    );
    let changes = gate::diff(&old, &new);
    assert!(
        changes
            .iter()
            .any(|c| c.starts_with("~ action open") && c.contains("(tab")),
        "{changes:?}"
    );
    assert!(
        changes.contains(&"+ verb tmuxy plugin dt: bin/cli".to_string()),
        "{changes:?}"
    );
    assert!(
        changes.contains(&"- verb tmuxy plugin devtools".to_string()),
        "{changes:?}"
    );
    assert!(gate::diff(&old, &old).is_empty());
}

#[test]
fn yes_without_the_reviewed_commit_installs_nothing() {
    let m = parsed(MANIFEST);
    let sha = "0123456789abcdef0123456789abcdef01234567";
    let subject = Subject {
        manifest: &m,
        source: "o/r",
        sha: Some(sha),
        previous: None,
    };
    let no_sha = gate::ask(
        &subject,
        &Answer {
            yes: true,
            sha: Vec::new(),
        },
    );
    assert!(no_sha.unwrap_err().to_string().contains("--sha"));
    let moved = gate::ask(
        &subject,
        &Answer {
            yes: true,
            sha: vec!["f".repeat(40)],
        },
    );
    assert!(moved.unwrap_err().to_string().contains("nothing installed"));
    let ok = gate::ask(
        &subject,
        &Answer {
            yes: true,
            sha: vec![sha.into()],
        },
    );
    assert!(ok.unwrap());
}

#[test]
fn yes_names_every_commit_a_dependency_brings() {
    let app = parsed(MANIFEST);
    let lib = parsed(&MANIFEST.replace("devtools", "lib"));
    let (app_sha, lib_sha) = ("a".repeat(40), "b".repeat(40));
    let subjects = [
        Subject {
            manifest: &app,
            source: "o/app",
            sha: Some(&app_sha),
            previous: None,
        },
        Subject {
            manifest: &lib,
            source: "o/lib",
            sha: Some(&lib_sha),
            previous: None,
        },
    ];
    let yes = |sha: Vec<String>| gate::ask_all(&subjects, &Answer { yes: true, sha });
    let only_app = yes(vec![app_sha.clone()]).unwrap_err().to_string();
    assert!(only_app.contains(&lib_sha), "{only_app}");
    let none = yes(Vec::new()).unwrap_err().to_string();
    assert!(
        none.contains(&format!("--sha {app_sha} --sha {lib_sha}")),
        "{none}"
    );
    assert!(yes(vec![lib_sha.to_uppercase(), app_sha.clone()]).unwrap());

    // A linked plugin has no commit, but the repository it depends on does.
    let linked = [
        Subject {
            sha: None,
            ..subjects[0]
        },
        Subject { ..subjects[1] },
    ];
    let linked_yes = gate::ask_all(
        &linked,
        &Answer {
            yes: true,
            sha: Vec::new(),
        },
    );
    assert!(linked_yes.unwrap_err().to_string().contains(&lib_sha));
}

#[test]
fn an_update_lists_every_section_it_changes() {
    let old = parsed(&format!(
        "{MANIFEST}\n[[keys]]\nkey = \"M-d\"\naction = \"open\"\n"
    ));
    let new = parsed(
        &format!(
            r#"{MANIFEST}
[[keys]]
key = "M-e"
action = "open"

[[link_handlers]]
id = "gh"
match = "url"
hosts = ["github.com"]
action = "open"

[[settings]]
key = "token"
type = "string"
secret = true

[[themes]]
id = "dusk"
file = "dusk.css"
"#
        )
        .replace(
            "requires = [",
            "depends = [{ name = \"lib\", source = \"o/lib\" }]\nrequires = [",
        ),
    );
    let changes = gate::diff(&old, &new);
    for want in [
        "+ key prefix M-e -> open",
        "- key prefix M-d",
        "+ link gh: github.com -> open",
        "+ setting token (string, secret)",
        "+ theme dusk: dusk.css",
        "+ depends lib from o/lib",
    ] {
        assert!(changes.iter().any(|c| c == want), "{want}: {changes:?}");
    }
}

/// A guard runs with nobody asking, so the gate names it and says when,
/// and an update that adds or changes one asks again.
#[test]
fn the_gate_lists_guards_and_an_update_shows_their_changes() {
    let guarded = format!(
        "{MANIFEST}\n[[guards]]\nid = \"unpushed\"\non = \"tab.close\"\ncommand = [\"bin/check\"]\n"
    );
    let m = parsed(&guarded);
    let text = gate::render(
        &Subject {
            manifest: &m,
            source: "someone/tmuxy-devtools",
            sha: None,
            previous: None,
        },
        false,
    );
    assert!(
        text.contains("guards    unpushed on tab.close: bin/check"),
        "{text}"
    );
    assert!(
        text.contains("guards run automatically, every time a pane or tab closes"),
        "{text}"
    );

    let old = parsed(MANIFEST);
    assert!(gate::diff(&old, &m).contains(&"+ guard unpushed on tab.close: bin/check".to_string()));
    let moved = parsed(&guarded.replace("tab.close", "pane.close"));
    assert!(
        gate::diff(&m, &moved).contains(&"~ guard unpushed on pane.close: bin/check".to_string())
    );
    assert!(gate::diff(&m, &old).contains(&"- guard unpushed".to_string()));
}

#[test]
fn the_guard_verb_prints_one_objection_a_line_or_json() {
    let objections = vec![tmuxy_core::plugins::guards::Objection {
        plugin: "git-guard".into(),
        guard: "unpushed".into(),
        message: "2 unpushed commits\non main".into(),
    }];
    assert_eq!(
        guard::answer(&objections, false),
        "2 unpushed commits; on main [git-guard:unpushed]\n"
    );
    let json: serde_json::Value = serde_json::from_str(&guard::answer(&objections, true)).unwrap();
    assert_eq!(json["ok"], false);
    assert_eq!(
        json["objections"][0]["message"],
        "2 unpushed commits\non main"
    );
    assert_eq!(guard::answer(&[], false), "");

    let parsed = <PluginArgs as clap::FromArgMatches>::from_arg_matches(
        &<PluginArgs as clap::Args>::augment_args(clap::Command::new("plugin"))
            .try_get_matches_from(["plugin", "guard", "tab.close", "@2", "--json"])
            .unwrap(),
    )
    .unwrap();
    assert!(parsed.json);
    assert!(matches!(
        parsed.verb,
        PluginCommand::Guard { ref event, ref target } if event == "tab.close" && target == "@2"
    ));
    assert!(
        <PluginArgs as clap::Args>::augment_args(clap::Command::new("plugin"))
            .try_get_matches_from(["plugin", "guard", "window.close", "@2"])
            .is_err(),
        "only the two events"
    );
}

#[test]
fn an_action_is_named_plugin_colon_id() {
    assert_eq!(
        split_target("devtools:open").ok().unwrap(),
        ("devtools".to_string(), "open".to_string())
    );
    for bad in ["devtools", "devtools:", ":open", "dev tools:open", "a:b;c"] {
        let failure = split_target(bad).err().unwrap();
        assert_eq!(failure.code, 2, "{bad}");
    }
}

#[test]
fn a_built_in_or_taken_verb_and_the_user_name_are_refused() {
    let base = std::env::temp_dir().join(format!("tmuxy-plugin-cli-{}", std::process::id()));
    let root = base.join("p");
    std::fs::create_dir_all(root.join("bin")).unwrap();
    for f in ["bin/open", "bin/cli"] {
        std::fs::write(root.join(f), "#!/bin/sh\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(root.join(f), std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    let empty = Registry::default();
    let m = parsed(MANIFEST);
    assert!(admissible(&empty, &m, &root, None).is_ok());

    let builtin = parsed(&MANIFEST.replace("verb = \"devtools\"", "verb = \"install\""));
    let err = admissible(&empty, &builtin, &root, None).err().unwrap();
    assert!(
        err.message.contains("is a `tmuxy plugin` command"),
        "{}",
        err.message
    );

    let user = parsed(&MANIFEST.replace("name = \"devtools\"", "name = \"user\""));
    assert!(admissible(&empty, &user, &root, None).is_err());

    let future = parsed(&MANIFEST.replace("api = 1", "api = 1\nmin_tmuxy = \"99.0.0\""));
    let err = admissible(&empty, &future, &root, None).err().unwrap();
    assert!(
        err.message.contains("needs tmuxy 99.0.0"),
        "{}",
        err.message
    );

    let missing = parsed(&MANIFEST.replace("bin/open", "bin/absent"));
    assert!(admissible(&empty, &missing, &root, None).is_err());
    std::fs::remove_dir_all(base).unwrap();
}

/// A verb runs as `tmuxy plugin <verb>`, so it may not be one of `plugin`'s
/// own subcommands: every name clap knows is in `RESERVED_VERBS`.
#[test]
fn every_plugin_subcommand_is_reserved_from_verbs() {
    #[derive(clap::Parser)]
    struct Wrapper {
        #[command(flatten)]
        args: PluginArgs,
    }
    let command = <Wrapper as clap::CommandFactory>::command();
    let names: Vec<String> = command
        .get_subcommands()
        .map(|c| c.get_name().to_string())
        .collect();
    assert!(names.len() >= 10, "{names:?}");
    for name in names {
        assert!(
            RESERVED_VERBS.contains(&name.as_str()),
            "{name} is not reserved"
        );
    }
}

#[test]
fn any_other_word_is_a_verb_with_its_arguments() {
    #[derive(clap::Parser)]
    struct Wrapper {
        #[command(flatten)]
        args: PluginArgs,
    }
    let parsed =
        <Wrapper as clap::Parser>::try_parse_from(["x", "devtools", "attach", "--port", "9"])
            .unwrap();
    match parsed.args.verb {
        PluginCommand::Verb(words) => assert_eq!(words, ["devtools", "attach", "--port", "9"]),
        other => panic!("parsed as {other:?}"),
    }
}

/// A plugin key's binding runs `action … --trigger key`
/// (`plugins::keys::binding_command`): the command line must take it.
#[test]
fn a_key_binding_command_line_parses() {
    #[derive(clap::Parser)]
    struct Wrapper {
        #[command(flatten)]
        args: PluginArgs,
    }
    let line = tmuxy_core::plugins::keys::binding_command("p", "a");
    let words: Vec<&str> = line
        .split_whitespace()
        .skip_while(|w| *w != "action")
        .take_while(|w| !w.starts_with('>'))
        .map(|w| if w == "#{pane_id}" { "%1" } else { w })
        .collect();
    let mut argv = vec!["x"];
    argv.extend(words);
    let parsed = <Wrapper as clap::Parser>::try_parse_from(&argv);
    assert!(parsed.is_ok(), "{argv:?}: {:?}", parsed.err());
}

#[test]
fn the_gate_lists_what_a_plugin_layout_runs_and_where_it_places() {
    let with_ui = format!(
        "{MANIFEST}\n[ui.items.\"devtools.port\"]\nkind = \"exec\"\nexec = [\"bin/port\", \"--short\"]\n\
         [ui.areas.\"status.right\"]\nadd = [\"devtools.port\"]\n"
    );
    let m = parsed(&with_ui);
    let subject = |previous| Subject {
        manifest: &m,
        source: "o/r",
        sha: None,
        previous,
    };
    let text = gate::render(&subject(None), false);
    assert!(
        text.contains("  ui runs   devtools.port (ui): bin/port --short"),
        "{text}"
    );
    assert!(text.contains("  ui places status.right"), "{text}");
    let old = parsed(MANIFEST);
    let update = gate::render(&subject(Some((&old, None))), false);
    assert!(
        update.contains("+ ui run devtools.port (ui): bin/port --short"),
        "{update}"
    );
    assert!(update.contains("+ ui area status.right"), "{update}");
    let plain = gate::render(
        &Subject {
            manifest: &old,
            ..subject(None)
        },
        false,
    );
    assert!(
        !plain.contains("ui runs"),
        "a plugin with no layout runs nothing there"
    );
}

#[test]
fn the_gate_lists_a_plugin_panel_and_shows_it_changed() {
    let panels = |argv: &str| {
        format!(
            "{MANIFEST}\n[ui.items.\"devtools.top\"]\nkind = \"panel\"\nview = \"pane\"\nexec = {argv}\n\
             [ui.items.\"devtools.site\"]\nkind = \"panel\"\npage = \"pages/site.html\"\n\
             [ui.areas.\"sidebar.right\"]\nadd = [\"devtools.top\", \"devtools.site\"]\n"
        )
    };
    let m = parsed(&panels("[\"bin/top\"]"));
    let subject = |manifest, previous| Subject {
        manifest,
        source: "o/r",
        sha: None,
        previous,
    };
    let text = gate::render(&subject(&m, None), false);
    assert!(
        text.contains("  ui runs   devtools.top (ui): bin/top"),
        "{text}"
    );
    assert!(
        text.contains("  ui pages  devtools.site (ui): pages/site.html"),
        "{text}"
    );
    assert!(text.contains("  ui places sidebar.right"), "{text}");
    let changed = parsed(&panels("[\"bin/top\", \"--all\"]"));
    let update = gate::render(&subject(&changed, Some((&m, None))), false);
    assert!(
        update.contains("~ ui run devtools.top (ui): bin/top --all"),
        "{update}"
    );
    let old = parsed(MANIFEST);
    let update = gate::render(&subject(&m, Some((&old, None))), false);
    assert!(
        update.contains("+ ui page devtools.site (ui): pages/site.html"),
        "{update}"
    );

    // A page's data file is shown beside it, and naming one is a change.
    let with_data = parsed(&panels("[\"bin/top\"]").replacen(
        "page = \"pages/site.html\"\n",
        "page = \"pages/site.html\"\ndata = \"live/site.json\"\n",
        1,
    ));
    let shown = "devtools.site (ui): pages/site.html, data from live/site.json in its state dir";
    let text = gate::render(&subject(&with_data, None), false);
    assert!(text.contains(&format!("  ui pages  {shown}")), "{text}");
    let update = gate::render(&subject(&with_data, Some((&m, None))), false);
    assert!(update.contains(&format!("~ ui page {shown}")), "{update}");
}

#[test]
fn the_gate_shows_each_method_and_an_update_that_changes_one_asks_again() {
    let with = |command: &str| {
        parsed(&format!(
            "{MANIFEST}\n[[methods]]\npage = \"pages/board.html\"\nname = \"rename\"\nargs = {{ name = \"string\", color = \"string?\" }}\ncommand = [{command}]\n"
        ))
    };
    let m = with("\"bin/rename\"");
    let subject = |manifest, previous| Subject {
        manifest,
        source: "someone/tmuxy-boards",
        sha: None,
        previous,
    };
    let text = gate::render(&subject(&m, None), false);
    assert!(
        text.contains(
            "methods   rename(color: string?, name: string) on pages/board.html: bin/rename"
        ),
        "{text}"
    );
    assert!(text.contains("with no question asked"), "{text}");

    let old = parsed(MANIFEST);
    let added = gate::diff(&old, &m);
    assert_eq!(
        added,
        vec!["+ method rename(color: string?, name: string) on pages/board.html: bin/rename"]
    );
    let moved = with("\"bin/other\"");
    assert_eq!(
        gate::diff(&m, &moved),
        vec!["~ method rename(color: string?, name: string) on pages/board.html: bin/other"]
    );
    assert_eq!(
        gate::diff(&m, &old),
        vec!["- method rename on pages/board.html"]
    );
    assert!(gate::diff(&m, &m).is_empty());
}
