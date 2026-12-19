//! Contract tests for the `tmuxy-verbs` binary: clap errors under `--json`,
//! help program names and exit codes. Runs the binary directly with no tmux.

#![cfg(feature = "native")]
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::process::{Command, Output};

fn verbs(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_tmuxy-verbs"))
        .args(args)
        .output()
        .unwrap()
}

#[test]
fn clap_parse_errors_with_json_emit_contract_failure_and_exit_2() {
    for args in [
        &["session", "restore", "--json"][..],
        &["session", "forget", "--json"],
        &["plugin", "new", "--json"],
        &["group", "bogus", "--json"],
    ] {
        let out = verbs(args);
        let stdout = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        assert_eq!(out.status.code(), Some(2), "{args:?}: stderr={stderr}");
        assert!(
            stderr.is_empty(),
            "{args:?}: expected empty stderr, got {stderr:?}"
        );
        let parsed: serde_json::Value = serde_json::from_str(&stdout)
            .unwrap_or_else(|e| panic!("{args:?}: stdout not JSON ({e}): {stdout:?}"));
        assert_eq!(parsed["ok"], false, "{args:?}: {parsed}");
        assert_eq!(parsed["code"], 2, "{args:?}: {parsed}");
        assert!(
            parsed["error"].as_str().is_some_and(|s| !s.is_empty()),
            "{args:?}: {parsed}"
        );
    }

    // --help still prints help and exits 0 even alongside --json.
    let help = verbs(&["session", "restore", "--help", "--json"]);
    assert_eq!(help.status.code(), Some(0));
    assert!(String::from_utf8_lossy(&help.stdout).contains("Usage:"));
}
