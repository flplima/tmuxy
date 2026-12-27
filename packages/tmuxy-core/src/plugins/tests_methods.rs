use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use super::lockfile::{Entry, Lockfile};
use super::manifest::{self, ArgType};
use super::methods::{self, Call, CallError, PaneFacts};
use super::registry::Registry;
use super::tests::{dirs_in, scratch};
use super::*;

const MANIFEST: &str = r#"
[plugin]
api = 1
name = "boards"
version = "0.1.0"

[[methods]]
page = "pages/board.html"
name = "rename"
title = "Rename..."
args = { name = "string", color = "string?", count = "number?", on = "boolean?", any = "json?" }
command = ["bin/rename"]

[[methods]]
page = "pages/board.html"
name = "clear"
command = ["bin/clear"]
"#;

fn errors(text: &str) -> Vec<String> {
    manifest::parse(text)
        .unwrap_err()
        .iter()
        .map(|d| d.render("m.toml"))
        .collect()
}

#[test]
fn methods_parse_and_alone_are_enough_for_a_plugin() {
    let m = manifest::parse(MANIFEST).unwrap();
    assert_eq!(m.methods.len(), 2);
    let rename = &m.methods[0];
    assert_eq!(rename.page, "pages/board.html");
    assert_eq!(rename.title.as_deref(), Some("Rename..."));
    assert_eq!(rename.command, vec!["bin/rename"]);
    let by_name = |name: &str| rename.args.iter().find(|a| a.name == name).unwrap();
    assert_eq!(by_name("name").kind, ArgType::String);
    assert!(!by_name("name").optional);
    assert_eq!(by_name("count").kind, ArgType::Number);
    assert!(by_name("count").optional);
    assert_eq!(by_name("on").kind, ArgType::Boolean);
    assert_eq!(by_name("any").kind, ArgType::Json);
    assert!(m.methods[1].args.is_empty(), "no args key: it takes none");
    assert!(m.capabilities().contains(&"methods"));
    assert_eq!(
        rename.signature(),
        "rename(any: json?, color: string?, count: number?, name: string, on: boolean?)"
    );
}

/// Each case changes one line of [`MANIFEST`] and names where the problem is
/// reported and what it says.
#[test]
fn each_manifest_rule_is_refused_on_its_line() {
    let cases: [(&str, &str, &str, &str); 11] = [
        (
            "page = \"pages/board.html\"",
            "page = \"../board.html\"",
            "8:8:",
            "must be a path inside the plugin",
        ),
        (
            "page = \"pages/board.html\"",
            "page = \"pages/board.txt\"",
            "8:8:",
            "is not an .html file",
        ),
        (
            "name = \"rename\"",
            "name = \"Rename\"",
            "9:8:",
            "method name",
        ),
        (
            "title = \"Rename...\"",
            "title = \"two\\nlines\"",
            "10:9:",
            "one line of text",
        ),
        (
            "command = [\"bin/rename\"]",
            "command = [\"/bin/sh\"]",
            "12:11:",
            "not absolute",
        ),
        (
            "count = \"number?\"",
            "count = \"integer?\"",
            "11:8:",
            "not a type",
        ),
        ("count = \"number?\"", "count = 3", "11:8:", "not a type"),
        (
            "name = \"string\"",
            "\"bad name\" = \"string\"",
            "11:8:",
            "letters, digits",
        ),
        (
            "command = [\"bin/rename\"]",
            "command = [\"bin/rename\"]\nshell = true",
            "13:1:",
            "unknown field `shell`",
        ),
        (
            "name = \"clear\"",
            "name = \"rename\"",
            "16:8:",
            "declared twice",
        ),
        (
            "command = [\"bin/clear\"]",
            "command = [\"bin/clear\"]\nplatforms = []",
            "",
            "platforms is empty",
        ),
    ];
    for (from, to, at, says) in cases {
        let errs = errors(&MANIFEST.replacen(from, to, 1));
        assert!(
            errs.iter()
                .any(|e| e.starts_with(&format!("m.toml:{at}")) && e.contains(says)),
            "{to}: wanted {says:?} at {at}, got {errs:?}"
        );
    }
}

#[test]
fn an_argument_problem_names_the_argument() {
    let errs = errors(&MANIFEST.replace("count = \"number?\"", "count = \"integer?\""));
    assert!(
        errs[0].contains("\"count\"") && errs[0].contains("not a type"),
        "{errs:?}"
    );

    let many: Vec<String> = (0..17).map(|i| format!("a{i} = \"string\"")).collect();
    let errs = errors(&MANIFEST.replace(
        "args = { name = \"string\", color = \"string?\", count = \"number?\", on = \"boolean?\", any = \"json?\" }",
        &format!("args = {{ {} }}", many.join(", ")),
    ));
    assert!(errs[0].contains("at most 16"), "{errs:?}");

    let long = "x".repeat(41);
    let errs = errors(&MANIFEST.replace("name = \"string\"", &format!("{long} = \"string\"")));
    assert!(errs[0].contains("at most 40"), "{errs:?}");

    let errs = errors(&MANIFEST.replace("name = \"rename\"", "name = \"a b\""));
    assert!(errs[0].contains("method name"), "{errs:?}");
}

/// A plugin with the two methods of [`MANIFEST`], whose commands are the
/// scripts given (`bin/<name>`), linked into a registry from `base/link`,
/// a symlink to the folder.
pub(super) fn install(base: &Path, scripts: &[(&str, &str)]) -> (Layout, PathBuf) {
    let dir = base.join("plugin");
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    std::fs::create_dir_all(dir.join("pages")).unwrap();
    std::fs::write(dir.join("pages/board.html"), "<p>board</p>").unwrap();
    std::fs::write(dir.join(MANIFEST_FILE), MANIFEST).unwrap();
    let mut scripts = scripts.to_vec();
    for name in ["rename", "clear"] {
        if !scripts.iter().any(|(n, _)| *n == name) {
            scripts.push((name, "exit 0"));
        }
    }
    for (name, body) in scripts {
        let path = dir.join("bin").join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    let link = base.join("link");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&dir, &link).unwrap();
    let dirs = dirs_in(base);
    let mut lock = Lockfile::default();
    lock.upsert(Entry::from_path("boards", &link));
    lock.save(&dirs).unwrap();
    (dirs, link)
}

const SOCKET: &str = "/tmp/tmux-1000/test-sock";

pub(super) fn facts<'a>(pane: &'a str, preview: &'a str, data: &'a str) -> PaneFacts<'a> {
    PaneFacts {
        pane,
        socket: SOCKET,
        widget: "preview",
        preview,
        data,
        source: "",
    }
}

pub(super) fn call<'a>(facts: PaneFacts<'a>, method: &'a str, args: &'a str) -> Call<'a> {
    Call {
        facts,
        method,
        args,
        timeout: Duration::from_secs(20),
    }
}

pub(super) fn page(link: &Path) -> String {
    link.join("pages/board.html").display().to_string()
}

#[test]
fn a_page_is_found_through_a_symlinked_plugin_folder() {
    let base = scratch("methods-links");
    let (dirs, link) = install(&base, &[]);
    let registry = Registry::load(&dirs).unwrap();
    let real = base.join("plugin/pages/board.html").display().to_string();
    for shown in [page(&link), real] {
        let found = methods::page_of(&registry, &facts("%1", &shown, "")).unwrap();
        assert_eq!(found.plugin.name, "boards", "{shown}");
        let names: Vec<&str> = found.methods.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, vec!["rename", "clear"]);
    }
}

#[test]
fn a_pane_that_is_no_page_with_methods_has_none_and_nothing_runs() {
    let base = scratch("methods-refused");
    let marker = base.join("ran");
    let (dirs, link) = install(
        &base,
        &[
            ("rename", &format!("touch {}", marker.display())),
            ("clear", &format!("touch {}", marker.display())),
        ],
    );
    let registry = Registry::load(&dirs).unwrap();
    let elsewhere = base.join("other.html");
    std::fs::write(&elsewhere, "x").unwrap();
    std::fs::write(base.join("plugin/pages/plain.html"), "x").unwrap();
    let shown = page(&link);
    let not_a_page = |f: PaneFacts<'_>| {
        let err = methods::call(&dirs, &registry, &call(f, "clear", "{}")).unwrap_err();
        assert!(matches!(err, CallError::NotAPage(_)), "{err:?}");
        err.to_string()
    };
    let mut shell = facts("%1", &shown, "");
    shell.widget = "";
    assert!(not_a_page(shell).contains("not showing a page"));
    assert!(not_a_page(facts("%1", "", "")).contains("not showing a page"));
    assert!(not_a_page(facts("../%1", &shown, "")).contains("not a pane id"));
    assert!(
        not_a_page(facts("%1", &elsewhere.display().to_string(), ""))
            .contains("no installed plugin")
    );
    let plain = base.join("plugin/pages/plain.html").display().to_string();
    assert!(not_a_page(facts("%1", &plain, "")).contains("no installed plugin"));
    assert!(not_a_page(facts(
        "%1",
        &base.join("gone.html").display().to_string(),
        ""
    ))
    .contains("not there"));

    let err = methods::call(
        &dirs,
        &registry,
        &call(facts("%1", &shown, ""), "delete", "{}"),
    )
    .unwrap_err();
    assert_eq!(
        err,
        CallError::NoMethod {
            name: "delete".into(),
            has: vec!["rename".into(), "clear".into()]
        }
    );
    assert!(err.to_string().contains("it has rename, clear"), "{err}");
    assert!(!marker.exists(), "no refused call ran its command");
}

#[test]
fn the_args_are_checked_before_anything_runs() {
    let base = scratch("methods-args");
    let marker = base.join("ran");
    let (dirs, link) = install(&base, &[("rename", &format!("touch {}", marker.display()))]);
    let registry = Registry::load(&dirs).unwrap();
    let shown = page(&link);
    let too_long = format!("{{\"name\":\"{}\"}}", "x".repeat(methods::MAX_ARGS_BYTES));
    let cases: [(&str, &str, &str); 9] = [
        ("{}", "rename", "missing argument name"),
        ("{\"name\":3}", "rename", "argument name is not a string"),
        (
            "{\"name\":\"a\",\"count\":\"3\"}",
            "rename",
            "argument count is not a number",
        ),
        (
            "{\"name\":\"a\",\"on\":1}",
            "rename",
            "argument on is not a boolean",
        ),
        (
            "{\"name\":\"a\",\"size\":1}",
            "rename",
            "unknown argument size",
        ),
        ("[\"a\"]", "rename", "one JSON object"),
        ("not json", "rename", "not JSON"),
        (&too_long, "rename", "the limit is"),
        ("{\"x\":1}", "clear", "unknown argument x; clear takes none"),
    ];
    for (args, method, says) in cases {
        let err = methods::call(
            &dirs,
            &registry,
            &call(facts("%1", &shown, ""), method, args),
        )
        .unwrap_err();
        assert!(matches!(err, CallError::BadArgs(_)), "{args}: {err:?}");
        assert!(err.to_string().contains(says), "{args}: {err}");
    }
    assert!(!marker.exists(), "no refused call ran its command");

    let ok = methods::call(
        &dirs,
        &registry,
        &call(
            facts("%1", &shown, ""),
            "rename",
            "{\"name\":\"a\",\"any\":null}",
        ),
    )
    .unwrap();
    assert_eq!(ok.status, 0);
    assert!(marker.exists(), "a call that passes the check runs");
}

#[test]
fn a_run_gets_its_stdin_its_environment_and_its_folder() {
    let base = scratch("methods-run");
    let (dirs, link) = install(
        &base,
        &[(
            "rename",
            "read line; echo \"stdin=$line\"; echo \"pwd=$(pwd -P)\"; echo \"pane=$TMUXY_TARGET_PANE\"; \
             echo \"data=${TMUXY_PAGE_DATA-unset}\"; echo \"plugin=$TMUXY_PLUGIN_NAME\"; \
             echo \"ctx=$TMUXY_PLUGIN_CONTEXT_JSON\"; echo oops >&2; read more; echo \"more=[$more]\"",
        )],
    );
    let registry = Registry::load(&dirs).unwrap();
    let shown = page(&link);
    let data = base.join("state.json").display().to_string();
    let ran = methods::call(
        &dirs,
        &registry,
        &call(
            facts("%7", &shown, &data),
            "rename",
            "{ \"name\" : \"x y\",\n \"color\": null }",
        ),
    );
    // `color` is a string?: null is not a string.
    assert!(matches!(ran, Err(CallError::BadArgs(_))), "{ran:?}");
    let ran = methods::call(
        &dirs,
        &registry,
        &call(
            facts("%7", &shown, &data),
            "rename",
            "{ \"name\" : \"x y\",\n \"count\": 2 }",
        ),
    )
    .unwrap();
    let lines: Vec<&str> = ran.stdout.lines().collect();
    // One line: the command reads it with `read`, and the key order is the
    // JSON library's, not the check's.
    let stdin: serde_json::Value =
        serde_json::from_str(lines[0].strip_prefix("stdin=").unwrap()).unwrap();
    assert_eq!(stdin, serde_json::json!({"name": "x y", "count": 2}));
    // `pwd -P` is the real path: macOS keeps its temp dir behind a link.
    let folder = base.join("plugin").canonicalize().unwrap();
    assert_eq!(lines[1], format!("pwd={}", folder.display()));
    assert_eq!(lines[2], "pane=%7");
    assert_eq!(lines[3], format!("data={data}"));
    assert_eq!(lines[4], "plugin=boards");
    let ctx: serde_json::Value =
        serde_json::from_str(lines[5].strip_prefix("ctx=").unwrap()).unwrap();
    assert_eq!(ctx["trigger"], "method");
    assert_eq!(ctx["method"], "rename");
    assert_eq!(ctx["pane"]["id"], "%7");
    assert_eq!(lines[6], "more=[]", "stdin closes after the line");
    assert_eq!(ran.stderr, "oops\n");
    assert_eq!(ran.status, 0);
    assert!(!ran.stdout_cut);

    let none = methods::call(
        &dirs,
        &registry,
        &call(facts("%7", &shown, ""), "rename", "{\"name\":\"a\"}"),
    )
    .unwrap();
    assert!(
        none.stdout.contains("data=unset"),
        "no data file, no variable: {}",
        none.stdout
    );

    let log = std::fs::read_to_string(log::path(&dirs, "boards")).unwrap();
    assert!(
        log.contains("method boards:rename in %7 exited with status 0"),
        "{log}"
    );
}

#[test]
fn another_status_is_reported_with_the_answer_so_far() {
    let base = scratch("methods-status");
    let (dirs, link) = install(&base, &[("clear", "echo half; echo why >&2; exit 4")]);
    let registry = Registry::load(&dirs).unwrap();
    let ran = methods::call(
        &dirs,
        &registry,
        &call(facts("%1", &page(&link), ""), "clear", "{}"),
    )
    .unwrap();
    assert_eq!(
        (ran.status, ran.stdout.as_str(), ran.stderr.as_str()),
        (4, "half\n", "why\n")
    );
}

#[test]
fn an_answer_past_the_cap_is_cut_and_says_so() {
    let base = scratch("methods-cap");
    let (dirs, link) = install(
        &base,
        &[(
            "clear",
            "head -c 2097152 /dev/zero | tr '\\0' x; head -c 200000 /dev/zero | tr '\\0' e >&2",
        )],
    );
    let registry = Registry::load(&dirs).unwrap();
    let ran = methods::call(
        &dirs,
        &registry,
        &call(facts("%1", &page(&link), ""), "clear", "{}"),
    )
    .unwrap();
    assert_eq!(ran.stdout.len(), methods::MAX_STDOUT_BYTES);
    assert!(ran.stdout_cut);
    assert_eq!(ran.stderr.len(), methods::MAX_STDERR_BYTES);
}

/// Whether the process is gone (a zombie waiting for its parent is).
#[cfg(target_os = "linux")]
pub(super) fn is_gone(pid: i32) -> bool {
    match std::fs::read_to_string(format!("/proc/{pid}/stat")) {
        Ok(stat) => stat
            .rsplit(')')
            .next()
            .is_some_and(|rest| rest.trim_start().starts_with('Z')),
        Err(_) => true,
    }
}

pub(super) fn wait_for(what: &str, mut done: impl FnMut() -> bool) {
    let start = Instant::now();
    while !done() {
        assert!(
            start.elapsed() < Duration::from_secs(60),
            "never happened: {what}"
        );
        std::thread::park_timeout(Duration::from_millis(20));
    }
}

#[cfg(target_os = "linux")]
#[test]
fn a_command_past_the_deadline_is_killed_with_its_children() {
    let base = scratch("methods-deadline");
    let pids = base.join("child.pid");
    let (dirs, link) = install(
        &base,
        &[(
            "clear",
            &format!("sleep 300 &\necho $! > {}\nwait", pids.display()),
        )],
    );
    let registry = Registry::load(&dirs).unwrap();
    let shown = page(&link);
    let mut slow = call(facts("%1", &shown, ""), "clear", "{}");
    slow.timeout = Duration::from_secs(1);
    let err = methods::call(&dirs, &registry, &slow).unwrap_err();
    assert_eq!(err, CallError::Failed("timed out after 1s".into()));
    let child: i32 = std::fs::read_to_string(&pids)
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    wait_for("the child of the command to be killed", || is_gone(child));
}

/// A method script that records `in <id>` and `out <id>` in `order` around a
/// wait for `release`, `<id>` being the call's `name` argument.
fn recording(base: &Path) -> String {
    let order = base.join("order");
    let release = base.join("release");
    format!(
        "read line; id=${{line#*:\\\"}}; id=${{id%%\\\"*}}; echo \"in $id\" >> {o}; \
         while [ ! -e {r} ]; do sleep 0.02; done; echo \"out $id\" >> {o}",
        o = order.display(),
        r = release.display()
    )
}

fn order_of(base: &Path) -> Vec<String> {
    std::fs::read_to_string(base.join("order"))
        .unwrap_or_default()
        .lines()
        .map(String::from)
        .collect()
}

#[test]
fn two_calls_on_one_pane_run_one_after_the_other_and_two_panes_do_not_wait() {
    let base = scratch("methods-serial");
    let (dirs, link) = install(
        &base,
        &[("rename", &recording(&base)), ("clear", "echo quick")],
    );
    let registry = Registry::load(&dirs).unwrap();
    let shown = page(&link);
    std::thread::scope(|scope| {
        let first = scope.spawn(|| {
            methods::call(
                &dirs,
                &registry,
                &call(facts("%1", &shown, ""), "rename", "{\"name\":\"a\"}"),
            )
        });
        wait_for("the first call to start", || order_of(&base) == ["in a"]);
        let second = scope.spawn(|| {
            methods::call(
                &dirs,
                &registry,
                &call(facts("%1", &shown, ""), "rename", "{\"name\":\"b\"}"),
            )
        });

        // Another pane is not held up by the first.
        let other = methods::call(
            &dirs,
            &registry,
            &call(facts("%2", &shown, ""), "clear", "{}"),
        )
        .unwrap();
        assert_eq!(other.stdout, "quick\n");

        // A call that cannot have its turn within its own deadline gives up,
        // and never runs.
        let mut impatient = call(facts("%1", &shown, ""), "rename", "{\"name\":\"c\"}");
        impatient.timeout = Duration::from_millis(300);
        let err = methods::call(&dirs, &registry, &impatient).unwrap_err();
        assert!(
            err.to_string().contains("waiting for another call on %1"),
            "{err}"
        );

        assert_eq!(
            order_of(&base),
            ["in a"],
            "nothing else started while the first held the pane"
        );
        std::fs::write(base.join("release"), "").unwrap();
        first.join().unwrap().unwrap();
        second.join().unwrap().unwrap();
    });
    assert_eq!(order_of(&base), ["in a", "out a", "in b", "out b"]);
}
