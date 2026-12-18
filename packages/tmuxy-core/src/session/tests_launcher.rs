use std::ffi::OsStr;
use std::path::Path;

use super::verb_loop;

/// The desktop app hands every word but its own to the CLI, and the CLI runs
/// a verb as `$TMUXY_SERVER_BIN $TMUXY_SERVER_SUBCOMMAND <verb>`. With the
/// binary naming the app and no subcommand, the two exec each other forever:
/// the app refuses, naming both variables.
#[test]
fn the_app_named_as_the_server_binary_without_a_subcommand_is_a_loop() {
    let app = Path::new("/opt/tmuxy/tmuxy");
    let why = verb_loop(Some(app.as_os_str()), None, app).expect("a loop");
    assert!(why.contains("TMUXY_SERVER_BIN"), "{why}");
    assert!(why.contains("TMUXY_SERVER_SUBCOMMAND"), "{why}");
    assert!(verb_loop(Some(app.as_os_str()), Some(OsStr::new("")), app).is_some());
}

#[test]
fn a_subcommand_another_binary_or_none_is_no_loop() {
    let app = Path::new("/opt/tmuxy/tmuxy");
    let server = OsStr::new("server");
    assert_eq!(verb_loop(Some(app.as_os_str()), Some(server), app), None);
    assert_eq!(
        verb_loop(Some(OsStr::new("/usr/bin/tmuxy-server")), None, app),
        None
    );
    assert_eq!(verb_loop(None, None, app), None);
    assert_eq!(verb_loop(Some(OsStr::new("")), None, app), None);
}

/// A link to the app (Homebrew's `opt/`, a `~/.local/bin` entry) is the app.
#[cfg(unix)]
#[test]
fn a_link_to_the_app_is_the_app() {
    let dir = std::env::temp_dir().join(format!("tmuxy-verb-loop-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let app = dir.join("tmuxy");
    let link = dir.join("link");
    std::fs::write(&app, "").unwrap();
    let _ = std::fs::remove_file(&link);
    std::os::unix::fs::symlink(&app, &link).unwrap();
    let found = verb_loop(Some(link.as_os_str()), None, &app);
    std::fs::remove_dir_all(&dir).unwrap();
    assert!(found.is_some());
}
