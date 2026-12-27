use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::lockfile::{Entry, Lockfile};
use super::manifest;
use super::openers::{self, Choice};
use super::registry::Registry;
use super::tests::{dirs_in, scratch};
#[cfg(target_os = "linux")]
use super::tests_methods::{is_gone, wait_for};
use super::*;

fn manifest_text(name: &str, extensions: &str) -> String {
    format!(
        r#"
[plugin]
api = 1
name = "{name}"
version = "0.1.0"

[[openers]]
extensions = {extensions}
page = "pages/table.html"
command = ["bin/rows"]
"#
    )
}

fn errors(text: &str) -> Vec<String> {
    manifest::parse(text)
        .unwrap_err()
        .iter()
        .map(|d| d.render("m.toml"))
        .collect()
}

#[test]
fn an_opener_parses_and_alone_is_enough_for_a_plugin() {
    let m = manifest::parse(&manifest_text("tables", r#"["csv", "tsv"]"#)).unwrap();
    assert_eq!(m.openers.len(), 1);
    assert_eq!(m.openers[0].extensions, vec!["csv", "tsv"]);
    assert_eq!(m.openers[0].page, "pages/table.html");
    assert_eq!(m.openers[0].command, vec!["bin/rows"]);
    assert!(m.capabilities().contains(&"openers"));
}

#[test]
fn each_opener_rule_is_refused_on_its_line() {
    let base = manifest_text("tables", r#"["csv"]"#);
    let cases: [(&str, &str, &str, &str); 10] = [
        (r#"["csv"]"#, r#"[]"#, "8:", "1 to 16 names"),
        (
            r#"["csv"]"#,
            r#"["CSV"]"#,
            "8:",
            "lowercase letters and digits",
        ),
        (r#"["csv"]"#, r#"[".csv"]"#, "8:", "no dot"),
        (r#"["csv"]"#, r#"[""]"#, "8:", "1 to 16 lowercase"),
        (
            r#"["csv"]"#,
            r#"["abcdefghijklmnopq"]"#,
            "8:",
            "1 to 16 lowercase",
        ),
        (r#"["csv"]"#, r#"["md"]"#, "8:", "shown by tmuxy itself"),
        (
            r#"["csv"]"#,
            r#"["csv", "csv"]"#,
            "8:",
            "claimed by two openers",
        ),
        ("pages/table.html", "../table.html", "9:", "page: "),
        (
            "pages/table.html",
            "pages/table.txt",
            "9:",
            "is not an .html file",
        ),
        (
            "bin/rows",
            "/bin/rows",
            "10:",
            "must be a path inside the plugin",
        ),
    ];
    for (from, to, line, says) in cases {
        let errs = errors(&base.replace(from, to));
        assert!(errs[0].contains(says), "{to}: {errs:?}");
        assert!(
            errs[0].starts_with(&format!("m.toml:{line}")),
            "{to}: {errs:?}"
        );
    }
    for builtin in ["md", "markdown", "html", "htm"] {
        let errs = errors(&base.replace(r#"["csv"]"#, &format!(r#"["{builtin}"]"#)));
        assert!(errs[0].contains("shown by tmuxy itself"), "{errs:?}");
    }
    let many: Vec<String> = (0..17).map(|i| format!("\"e{i}\"")).collect();
    let errs = errors(&base.replace(r#"["csv"]"#, &format!("[{}]", many.join(", "))));
    assert!(errs[0].contains("1 to 16 names, not 17"), "{errs:?}");
    let twice = format!("{base}\n[[openers]]\nextensions = [\"csv\"]\npage = \"pages/table.html\"\ncommand = [\"bin/rows\"]\n");
    let errs = errors(&twice);
    assert!(errs[0].contains("claimed by two openers"), "{errs:?}");
    assert!(errs[0].starts_with("m.toml:13:"), "{errs:?}");
    let errs = errors(&format!("{base}id = \"x\"\n"));
    assert!(errs[0].contains("unknown field"), "{errs:?}");
    let errs = errors(&format!("{base}platforms = []\n"));
    assert!(errs[0].contains("platforms is empty"), "{errs:?}");
}

/// A plugin at `base/<name>` that claims `extensions`; its command prints
/// `script`'s output (`bin/rows` is a `/bin/sh` script).
fn plugin(base: &Path, name: &str, extensions: &str, script: &str) -> PathBuf {
    let dir = base.join(name);
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    std::fs::create_dir_all(dir.join("pages")).unwrap();
    std::fs::write(dir.join("pages/table.html"), "<p>table</p>").unwrap();
    std::fs::write(dir.join(MANIFEST_FILE), manifest_text(name, extensions)).unwrap();
    let path = dir.join("bin/rows");
    std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    dir
}

fn lock_of(dirs: &Layout, plugins: &[(&str, &Path)]) {
    let mut lock = Lockfile::default();
    for (name, dir) in plugins {
        lock.upsert(Entry::from_path(name, dir));
    }
    lock.save(dirs).unwrap();
}

fn picked(registry: &Registry, picks: &[(&str, &str)], ext: &str, with: Option<&str>) -> String {
    let picks: BTreeMap<String, String> = picks
        .iter()
        .map(|(e, p)| (e.to_string(), p.to_string()))
        .collect();
    match openers::choose(registry, &picks, ext, with) {
        Err(e) => format!("error: {e}"),
        Ok(Choice::Builtin) => "builtin".into(),
        Ok(Choice::Nobody) => "nobody".into(),
        Ok(Choice::One(c)) => format!("one: {}", c.plugin.name),
        Ok(Choice::Several(list)) => {
            let names: Vec<&str> = list.iter().map(|c| c.plugin.name.as_str()).collect();
            format!("several: {}", names.join(", "))
        }
    }
}

#[test]
fn the_rules_decide_in_order() {
    let base = scratch("openers-rules");
    let dirs = dirs_in(&base);
    let tables = plugin(&base, "tables", r#"["csv"]"#, "exit 0");
    let grid = plugin(&base, "grid", r#"["csv", "tsv"]"#, "exit 0");
    let only = plugin(&base, "lonely", r#"["log"]"#, "exit 0");
    lock_of(
        &dirs,
        &[("tables", &tables), ("grid", &grid), ("lonely", &only)],
    );
    let registry = Registry::load(&dirs).unwrap();

    // 1. tmuxy's own types, whatever else is asked.
    for ext in ["md", "markdown", "html", "htm"] {
        assert_eq!(picked(&registry, &[], ext, Some("grid")), "builtin");
    }
    // 2. --with decides, this time only; or says which part is wrong.
    assert_eq!(
        picked(&registry, &[("csv", "tables")], "csv", Some("grid")),
        "one: grid"
    );
    let missing = picked(&registry, &[], "csv", Some("nope"));
    assert!(
        missing.contains("no plugin named \"nope\" is installed"),
        "{missing}"
    );
    let wrong = picked(&registry, &[], "csv", Some("lonely"));
    assert!(
        wrong.contains("\"lonely\" does not open .csv files"),
        "{wrong}"
    );
    // 4. A kept pick decides; one that no longer holds is ignored.
    assert_eq!(
        picked(&registry, &[("csv", "grid")], "csv", None),
        "one: grid"
    );
    assert_eq!(
        picked(&registry, &[("csv", "gone")], "csv", None),
        "several: grid, tables"
    );
    assert_eq!(
        picked(&registry, &[("csv", "lonely")], "csv", None),
        "several: grid, tables"
    );
    // 5. The only claim.
    assert_eq!(picked(&registry, &[], "tsv", None), "one: grid");
    assert_eq!(
        picked(&registry, &[], "LOG".to_lowercase().as_str(), None),
        "one: lonely"
    );
    // 6. Several claims and nothing decides.
    assert_eq!(picked(&registry, &[], "csv", None), "several: grid, tables");
    // 7. None.
    assert_eq!(picked(&registry, &[], "xyz", None), "nobody");
    assert_eq!(
        openers::extension_of(Path::new("/a/B.CSV")).as_deref(),
        Some("csv")
    );
    assert_eq!(openers::extension_of(Path::new("/a/Makefile")), None);
}

#[test]
fn the_users_own_plugin_beats_a_kept_pick() {
    let base = scratch("openers-user");
    let dirs = dirs_in(&base);
    let theirs = plugin(&base, "grid", r#"["csv"]"#, "exit 0");
    lock_of(&dirs, &[("grid", &theirs)]);
    std::fs::create_dir_all(&dirs.config).unwrap();
    std::fs::create_dir_all(dirs.config.join("pages")).unwrap();
    std::fs::create_dir_all(dirs.config.join("bin")).unwrap();
    std::fs::write(dirs.config.join("pages/table.html"), "<p>mine</p>").unwrap();
    std::fs::write(dirs.config.join("bin/rows"), "#!/bin/sh\nexit 0\n").unwrap();
    std::fs::write(
        dirs.user_plugin_manifest(),
        manifest_text(USER_PLUGIN, r#"["csv"]"#),
    )
    .unwrap();
    let registry = Registry::load(&dirs).unwrap();
    assert_eq!(
        picked(&registry, &[("csv", "grid")], "csv", None),
        format!("one: {USER_PLUGIN}")
    );
    assert_eq!(picked(&registry, &[], "csv", Some("grid")), "one: grid");
}

#[test]
fn the_lockfile_keeps_picks_sorted_and_leaves_them_out_while_empty() {
    let base = scratch("openers-lock");
    let dirs = dirs_in(&base);
    let mut lock = Lockfile::default();
    lock.save(&dirs).unwrap();
    let text = std::fs::read_to_string(dirs.lockfile()).unwrap();
    assert!(!text.contains("open_with"), "{text}");
    lock.upsert(Entry::from_path("tables", Path::new("/x/tables")));
    lock.open_with.insert("tsv".into(), "tables".into());
    lock.open_with.insert("csv".into(), "grid".into());
    lock.save(&dirs).unwrap();
    let text = std::fs::read_to_string(dirs.lockfile()).unwrap();
    assert!(
        text.find("\"csv\"").unwrap() < text.find("\"tsv\"").unwrap(),
        "{text}"
    );
    let back = Lockfile::load(&dirs).unwrap();
    assert_eq!(back.open_with.get("csv").map(String::as_str), Some("grid"));
    let mut back = back;
    back.remove("tables");
    assert_eq!(
        back.open_with.len(),
        1,
        "only the picks of the plugin removed go"
    );
    assert!(back.open_with.contains_key("csv"));
    std::fs::write(dirs.lockfile(), r#"{"version": 1, "plugins": []}"#).unwrap();
    assert!(Lockfile::load(&dirs).unwrap().open_with.is_empty());
}

fn run_with(
    script: &str,
    secs: u64,
) -> (
    String,
    std::result::Result<String, openers::OpenError>,
    Layout,
) {
    let base = scratch("openers-run");
    let dirs = dirs_in(&base);
    let dir = plugin(&base, "tables", r#"["csv"]"#, script);
    lock_of(&dirs, &[("tables", &dir)]);
    let file = base.join("rows.csv");
    std::fs::write(&file, "a,b\n1,2\n").unwrap();
    let registry = Registry::load(&dirs).unwrap();
    let found = openers::claims(&registry, "csv");
    let result = openers::produce(&dirs, &found[0], &file, "%3", Duration::from_secs(secs));
    (base.display().to_string(), result, dirs)
}

#[test]
fn the_command_gets_the_file_and_its_value_is_the_data() {
    let script = r#"printf '{"file":"%s","trigger":"%s","name":"%s"}' "$1" \
  "$(printf '%s' "$TMUXY_PLUGIN_CONTEXT_JSON" | sed 's/.*"trigger":"\([a-z]*\)".*/\1/')" "$TMUXY_PLUGIN_NAME""#;
    let (base, result, dirs) = run_with(script, 10);
    let value: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
    assert_eq!(value["file"], format!("{base}/rows.csv"));
    assert_eq!(value["trigger"], "open");
    assert_eq!(value["name"], "tables");
    let log = std::fs::read_to_string(log::path(&dirs, "tables")).unwrap();
    assert_eq!(log.lines().count(), 1, "{log}");
    assert!(
        log.contains("open tables:pages/table.html") && log.contains(" ok"),
        "{log}"
    );
}

#[test]
fn the_context_names_the_file_and_the_page() {
    let (base, result, _) = run_with(r#"printf '%s' "$TMUXY_PLUGIN_CONTEXT_JSON""#, 10);
    let context: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
    assert_eq!(context["trigger"], "open");
    assert_eq!(context["file"], format!("{base}/rows.csv"));
    assert_eq!(context["page"], "pages/table.html");
}

#[test]
fn a_command_that_does_not_make_one_value_fails_with_its_reason() {
    let (_, result, dirs) = run_with("echo not json", 10);
    assert!(result
        .unwrap_err()
        .0
        .contains("did not print one JSON value"));
    let (_, result, _) = run_with("echo '1 2'", 10);
    assert!(result
        .unwrap_err()
        .0
        .contains("did not print one JSON value"));
    let (_, result, _) = run_with("echo '[1]'; echo '[2]'", 10);
    assert!(result.is_err(), "two values are not one");
    let (_, result, _) = run_with("echo '  [1, 2]  '", 10);
    assert_eq!(result.unwrap(), "[1, 2]");
    let (_, result, _) = run_with("echo 7", 10);
    assert_eq!(result.unwrap(), "7", "any one JSON value");
    let log = std::fs::read_to_string(log::path(&dirs, "tables")).unwrap();
    assert!(log.contains("failed:"), "{log}");
}

#[test]
fn more_than_a_mebibyte_is_a_failure() {
    let (_, result, _) = run_with(
        "printf '\"'; head -c 1048700 /dev/zero | tr '\\0' x; printf '\"'",
        20,
    );
    assert!(result.unwrap_err().0.contains("more than 1048576 bytes"));
    let (_, result, _) = run_with(
        "printf '\"'; head -c 1000000 /dev/zero | tr '\\0' x; printf '\"'",
        20,
    );
    assert_eq!(result.unwrap().len(), 1_000_002);
}

#[test]
fn a_failing_command_shows_the_end_of_its_stderr() {
    let script =
        "i=0; while [ $i -lt 30 ]; do echo \"line $i\" >&2; i=$((i+1)); done; echo '1'; exit 3";
    let (_, result, _) = run_with(script, 10);
    let message = result.unwrap_err().0;
    assert!(message.contains("exited with status 3"), "{message}");
    assert!(
        message.contains("line 29") && message.contains("line 20"),
        "{message}"
    );
    assert!(
        !message.contains("line 19\n") && !message.contains("line 0\n"),
        "{message}"
    );
}

#[cfg(target_os = "linux")]
#[test]
fn a_command_that_never_ends_is_killed_with_what_it_started() {
    let base = scratch("openers-kill");
    let pids = base.join("pids");
    let script = format!(
        "sleep 300 &\necho $! > {0}\necho $$ >> {0}\nwait",
        pids.display()
    );
    let dirs = dirs_in(&base);
    let dir = plugin(&base, "tables", r#"["csv"]"#, &script);
    lock_of(&dirs, &[("tables", &dir)]);
    let file = base.join("rows.csv");
    std::fs::write(&file, "x").unwrap();
    let registry = Registry::load(&dirs).unwrap();
    let found = openers::claims(&registry, "csv");
    let began = std::time::Instant::now();
    let err = openers::produce(&dirs, &found[0], &file, "%3", Duration::from_secs(2)).unwrap_err();
    assert!(err.0.contains("timed out after 2s"), "{err}");
    assert!(began.elapsed() < Duration::from_secs(30));
    let text = std::fs::read_to_string(&pids).unwrap();
    for pid in text.split_whitespace() {
        let pid: i32 = pid.parse().unwrap();
        wait_for("what the command started to be killed", || is_gone(pid));
    }
}

#[test]
fn a_data_file_is_a_folder_of_its_own_and_is_replaced_whole() {
    let base = scratch("openers-data");
    let dirs = dirs_in(&base);
    let (dir_a, file_a) = openers::create_data(&dirs, "tables", "[1]").unwrap();
    let (dir_b, file_b) = openers::create_data(&dirs, "tables", "[2]").unwrap();
    assert_ne!(dir_a, dir_b);
    assert!(file_a.starts_with(dirs.plugin_state("tables")));
    assert_eq!(std::fs::read_to_string(&file_a).unwrap(), "[1]");
    openers::replace_data(&dirs, "tables", &file_a, "[3]").unwrap();
    assert_eq!(std::fs::read_to_string(&file_a).unwrap(), "[3]");
    assert_eq!(std::fs::read_to_string(&file_b).unwrap(), "[2]");
    let stray = base.join("elsewhere.json");
    let err = openers::replace_data(&dirs, "tables", &stray, "[]").unwrap_err();
    assert!(err.0.contains("not a data file tmuxy made"), "{err}");
    assert!(!stray.exists());
}
