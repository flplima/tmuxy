//! `tmuxy open`'s opener steps: the question and the pick it keeps, the
//! refusals and their exit codes, and the data file a run makes. The rules
//! and the run are `tmuxy_core::plugins::openers`'s, tested there.

use std::io::Cursor;

use super::*;
use tmuxy_core::plugins::lockfile::Entry;

fn manifest(name: &str, extension: &str) -> String {
    format!(
        r#"
[plugin]
api = 1
name = "{name}"
version = "0.1.0"

[[openers]]
extensions = ["{extension}"]
page = "pages/table.html"
command = ["bin/rows"]
"#
    )
}

struct Setup {
    dirs: Layout,
    file: PathBuf,
}

/// One plugin per `(name, extension)`, each printing its own name as the
/// data; and `rows.csv` in a scratch folder.
fn setup(tag: &str, plugins: &[(&str, &str)]) -> Setup {
    let base = std::env::temp_dir().join(format!(
        "tmuxy-opener-test-{tag}-{}-{}",
        std::process::id(),
        tmuxy_core::random::token()
    ));
    let dirs = Layout {
        config: base.join("config"),
        data: base.join("data"),
        state: base.join("state"),
        home: base.clone(),
    };
    let mut lock = Lockfile::default();
    for (name, extension) in plugins {
        let dir = base.join(name);
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        std::fs::create_dir_all(dir.join("pages")).unwrap();
        std::fs::write(dir.join("pages/table.html"), "<p>").unwrap();
        std::fs::write(dir.join("tmuxy-plugin.toml"), manifest(name, extension)).unwrap();
        let path = dir.join("bin/rows");
        std::fs::write(
            &path,
            format!("#!/bin/sh\necho '{{\"from\":\"{name}\"}}'\n"),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        lock.upsert(Entry::from_path(name, &dir));
    }
    lock.save(&dirs).unwrap();
    let file = base.join("rows.csv");
    std::fs::write(&file, "a,b\n").unwrap();
    Setup { dirs, file }
}

fn plugin_of(found: Result<Found, Refusal>) -> String {
    match found {
        Ok(Found::Plugin { name, .. }) => name,
        other => format!("{other:?}"),
    }
}

fn asked(s: &Setup, answer: &str) -> (Result<Found, Refusal>, String) {
    let mut input = Cursor::new(answer.as_bytes().to_vec());
    let mut out = Vec::new();
    let found = find(
        &s.dirs,
        &s.file,
        None,
        false,
        Some((&mut input as &mut dyn BufRead, &mut out as &mut dyn Write)),
    );
    (found, String::from_utf8(out).unwrap())
}

#[test]
fn a_question_is_asked_once_and_its_answer_is_kept() {
    let s = setup("ask", &[("tables", "csv"), ("grid", "csv")]);
    // The registry lists plugins by name.
    let (found, said) = asked(&s, "2\n");
    assert_eq!(plugin_of(found), "tables");
    assert!(
        said.contains("1) grid") && said.contains("2) tables"),
        "{said}"
    );
    assert!(said.contains(".csv"), "{said}");
    let lock = Lockfile::load(&s.dirs).unwrap();
    assert_eq!(
        lock.open_with.get("csv").map(String::as_str),
        Some("tables")
    );
    // The next time nothing is asked: an empty input would refuse.
    let (found, said) = asked(&s, "");
    assert_eq!(plugin_of(found), "tables");
    assert_eq!(said, "");
}

#[test]
fn an_answer_that_is_not_in_the_list_opens_nothing_and_keeps_nothing() {
    let s = setup("bad-answer", &[("tables", "csv"), ("grid", "csv")]);
    for answer in ["3\n", "0\n", "x\n", "\n", ""] {
        let (found, _) = asked(&s, answer);
        let refusal = found.unwrap_err();
        assert_eq!(refusal.code, EXIT_FAILED);
        assert!(refusal.message.contains("nothing opened"), "{refusal:?}");
    }
    assert!(Lockfile::load(&s.dirs).unwrap().open_with.is_empty());
}

#[test]
fn with_no_terminal_several_claims_name_the_plugins_and_with() {
    let s = setup("noterm", &[("tables", "csv"), ("grid", "csv")]);
    let refusal = find(&s.dirs, &s.file, None, false, None).unwrap_err();
    assert_eq!(refusal.code, EXIT_FAILED);
    assert!(refusal.message.contains("grid, tables"), "{refusal:?}");
    assert!(refusal.message.contains("--with"), "{refusal:?}");
    let with = find(&s.dirs, &s.file, Some("grid"), false, None);
    assert_eq!(plugin_of(with), "grid");
    assert!(
        Lockfile::load(&s.dirs).unwrap().open_with.is_empty(),
        "--with keeps nothing"
    );
}

#[test]
fn no_claim_is_nobody_and_data_or_net_with_an_opener_is_a_usage_error() {
    let s = setup("none", &[("tables", "csv")]);
    let other = s.file.with_file_name("x.xyz");
    assert_eq!(find(&s.dirs, &other, None, false, None), Ok(Found::Nobody));
    assert_eq!(find(&s.dirs, &other, None, true, None), Ok(Found::Nobody));
    let md = s.file.with_file_name("x.md");
    assert_eq!(find(&s.dirs, &md, None, false, None), Ok(Found::Nobody));
    let refusal = find(&s.dirs, &s.file, None, true, None).unwrap_err();
    assert_eq!(refusal.code, EXIT_USAGE);
    assert!(
        refusal.message.contains("--data and --net are for a page"),
        "{refusal:?}"
    );
    let found = find(&s.dirs, &s.file, None, false, None).unwrap();
    let Found::Plugin { name, page } = found else {
        panic!("{found:?}")
    };
    assert_eq!(name, "tables");
    assert!(page.ends_with("tables/pages/table.html"), "{page:?}");
}

#[test]
fn a_run_writes_the_data_file_and_a_second_replaces_it() {
    let s = setup("run", &[("tables", "csv")]);
    let (dir, file) = make_data(&s.dirs, "tables", &s.file, "%3", None)
        .unwrap()
        .unwrap();
    assert!(file.starts_with(&dir));
    assert_eq!(
        std::fs::read_to_string(&file).unwrap().trim(),
        r#"{"from":"tables"}"#
    );
    std::fs::write(&file, "old").unwrap();
    assert_eq!(
        make_data(&s.dirs, "tables", &s.file, "%3", Some(&file)),
        Ok(None)
    );
    assert!(std::fs::read_to_string(&file).unwrap().contains("tables"));
    let refusal = make_data(&s.dirs, "tables", &s.file, "3", None).unwrap_err();
    assert_eq!(refusal.code, EXIT_USAGE);
    let refusal = make_data(&s.dirs, "nope", &s.file, "%3", None).unwrap_err();
    assert!(
        refusal.message.contains("does not open .csv files"),
        "{refusal:?}"
    );
}
