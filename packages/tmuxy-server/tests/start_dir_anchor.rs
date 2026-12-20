//! Real-tmux start-directory contract: every caller that opens a pane, tab,
//! float, group member, stack row, or restored session starts it in the named
//! anchor pane's literal directory — never the session's focused pane's
//! directory, never the CLI process's cwd, and preserving `#` format tokens
//! (`#S`) and trailing `;`.

#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "common/cli_contract.rs"]
mod cli_contract;
#[path = "common/poll.rs"]
mod poll;
#[allow(dead_code)]
#[path = "common/verb.rs"]
mod verb;

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use cli_contract::{assert_ok_json, stderr, CliEnv};
use poll::eventually;
use tmuxy_core::TmuxLiteral;

fn scripts_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../tmuxy-cli/bin/tmuxy")
}

struct AnchorFixture {
    env: CliEnv,
    focused_dir: String,
    anchor_dir: String,
    anchor_pane: String,
    anchor_win: String,
}

impl AnchorFixture {
    fn setup(tag: &str) -> Self {
        let env = CliEnv::with_server(tag);
        // Set TMUXY_SERVER_BIN / TMUXY_DATA_DIR on the tmux server so hooks
        // and `run-shell` helpers find this build's binary and scripts.
        env.tmux(&[
            "set-environment",
            "-g",
            "TMUXY_SERVER_BIN",
            env!("CARGO_BIN_EXE_tmuxy-server"),
        ]);
        env.tmux(&["set-environment", "-g", "-u", "TMUXY_SERVER_SUBCOMMAND"]);
        let data = env.home().join("data");
        std::fs::create_dir_all(data.join("bin")).unwrap();
        let _ = std::os::unix::fs::symlink(scripts_dir(), data.join("bin/tmuxy"));
        env.tmux(&[
            "set-environment",
            "-g",
            "TMUXY_DATA_DIR",
            data.to_str().unwrap(),
        ]);
        env.tmux(&[
            "set-environment",
            "-g",
            "TMUXY_STATE_DIR",
            env.home().join("state").to_str().unwrap(),
        ]);

        let focused = env.home().join("focused");
        let anchor = env.home().join("an#Schor;");
        std::fs::create_dir_all(&focused).unwrap();
        std::fs::create_dir_all(&anchor).unwrap();
        let focused_dir = focused.canonicalize().unwrap().display().to_string();
        let anchor_dir = anchor.canonicalize().unwrap().display().to_string();

        // Window 0 (focused) sits in `focused_dir`.
        env.tmux(&["respawn-pane", "-k", "-t", "work:0", "-c", &focused_dir]);
        // Window 1 (background, non-focused) sits in `anchor_dir` (`#S` + trailing `;`).
        let anchor_dir_arg = TmuxLiteral::new(&anchor_dir).for_format_argv();
        let created = env.tmux(&[
            "new-window",
            "-d",
            "-t",
            "work:1",
            "-c",
            &anchor_dir_arg,
            "-P",
            "-F",
            "#{pane_id} #{window_id}",
        ]);
        let mut parts = created.split_whitespace();
        let anchor_pane = parts.next().unwrap().to_string();
        let anchor_win = parts.next().unwrap().to_string();

        // Wait until both shells settle in their respective directories.
        let pane_cwd =
            |p: &str| env.tmux(&["display-message", "-p", "-t", p, "#{pane_current_path}"]);
        eventually("focused shell cwd", || pane_cwd("work:0.0") == focused_dir);
        eventually("anchor shell cwd", || pane_cwd(&anchor_pane) == anchor_dir);

        // Ensure window 0 is indeed the active/focused window of session `work`.
        assert_eq!(
            env.tmux(&["display-message", "-p", "-t", "=work:", "#{window_id}"]),
            env.tmux(&["display-message", "-p", "-t", "work:0", "#{window_id}"])
        );

        Self {
            env,
            focused_dir,
            anchor_dir,
            anchor_pane,
            anchor_win,
        }
    }

    fn cli_from_anchor(&self, args: &[&str]) -> std::process::Output {
        self.env
            .cli_with_env(args, &[("TMUX_PANE", &self.anchor_pane)])
    }

    fn start_path(&self, target: &str) -> String {
        self.env.tmux(&[
            "display-message",
            "-p",
            "-t",
            target,
            "#{?pane_start_path,#{pane_start_path},#{pane_current_path}}",
        ])
    }

    fn assert_in_anchor_dir(&self, pane: &str, label: &str) {
        eventually(label, || self.start_path(pane) == self.anchor_dir);
    }
}

#[test]
fn non_focused_anchor_pane_sets_start_dir_for_every_open_caller() {
    let f = AnchorFixture::setup("startdir-open");

    // 1. `agent spawn --place split` from non-focused anchor pane.
    let spawn_split = assert_ok_json(
        &f.cli_from_anchor(&[
            "agent", "spawn", "--agent", "cmd", "--place", "split", "--json", "--", "sleep", "60",
        ]),
        "agent spawn split",
    );
    let p_spawn_split = spawn_split["paneId"].as_str().unwrap().to_string();
    f.assert_in_anchor_dir(&p_spawn_split, "agent spawn --place split");
    f.env.tmux(&["kill-pane", "-t", &p_spawn_split]);

    // 2. `agent spawn --place stack` from non-focused anchor pane.
    let spawn_stack = assert_ok_json(
        &f.cli_from_anchor(&[
            "agent", "spawn", "--agent", "cmd", "--place", "stack", "--json", "--", "sleep", "60",
        ]),
        "agent spawn stack",
    );
    let p_spawn_stack = spawn_stack["paneId"].as_str().unwrap().to_string();
    f.assert_in_anchor_dir(&p_spawn_stack, "agent spawn --place stack");
    f.env.tmux(&["kill-pane", "-t", &p_spawn_stack]);

    // 3. `pane split` from non-focused anchor pane.
    let split = assert_ok_json(
        &f.cli_from_anchor(&["pane", "split", "-h", "--json"]),
        "pane split",
    );
    let p_split = split["paneId"].as_str().unwrap().to_string();
    f.assert_in_anchor_dir(&p_split, "pane split");
    f.env.tmux(&["kill-pane", "-t", &p_split]);

    // 4. `pane run` (no `--cwd`) from non-focused anchor pane.
    let run = assert_ok_json(
        &f.cli_from_anchor(&[
            "pane",
            "run",
            "--focus=false",
            "--json",
            "--",
            "sleep",
            "60",
        ]),
        "pane run",
    );
    let p_run = run["paneId"].as_str().unwrap().to_string();
    f.assert_in_anchor_dir(&p_run, "pane run");
    f.env.tmux(&["kill-pane", "-t", &p_run]);

    // 5. `tab create` from non-focused anchor pane.
    let tab = assert_ok_json(
        &f.cli_from_anchor(&["tab", "create", "from-anchor", "--json"]),
        "tab create",
    );
    let tab_id = tab["tabId"].as_str().unwrap().to_string();
    let tab_pane = f
        .env
        .tmux(&["display-message", "-p", "-t", &tab_id, "#{pane_id}"]);
    f.assert_in_anchor_dir(&tab_pane, "tab create");
    f.env.tmux(&["kill-window", "-t", &tab_id]);

    // Re-focus window 0 (tab create without -d may have focused the new tab).
    f.env.tmux(&["select-window", "-t", "work:0"]);

    // 6. `pane float --detach` from non-focused anchor pane.
    let float = assert_ok_json(
        &f.cli_from_anchor(&["pane", "float", "--detach", "--json", "--", "sleep", "60"]),
        "pane float",
    );
    let p_float = float["paneId"].as_str().unwrap().to_string();
    f.assert_in_anchor_dir(&p_float, "pane float");
    f.env.tmux(&["kill-pane", "-t", &p_float]);

    // 7. `stack new <anchor>` script directly against the non-focused anchor.
    let before_panes: std::collections::BTreeSet<String> = f
        .env
        .tmux(&["list-panes", "-t", &f.anchor_win, "-F", "#{pane_id}"])
        .lines()
        .map(String::from)
        .collect();
    let stack_out = Command::new("bash")
        .arg(scripts_dir().join("stack"))
        .args(["new", &f.anchor_pane])
        .stdin(Stdio::null())
        .env_remove("TMUX")
        .env_remove("TMUX_PANE")
        .env("TMUX_SOCKET", &f.env.socket)
        .env("TMUX_TMPDIR", &f.env.tmux_tmpdir)
        .output()
        .expect("stack script runs");
    assert!(
        stack_out.status.success(),
        "stack new failed: {}",
        stderr(&stack_out)
    );
    let after_panes: std::collections::BTreeSet<String> = f
        .env
        .tmux(&["list-panes", "-t", &f.anchor_win, "-F", "#{pane_id}"])
        .lines()
        .map(String::from)
        .collect();
    let stacked = after_panes
        .difference(&before_panes)
        .next()
        .expect("stack new created a pane");
    f.assert_in_anchor_dir(stacked, "stack new");
    f.env.tmux(&["kill-pane", "-t", stacked]);

    // 8. `pane group add` from non-focused anchor pane (last, since it parks
    //    `anchor_pane` in the stash and swaps the new member into its slot).
    assert_ok_json(
        &f.cli_from_anchor(&["pane", "group", "add", &f.anchor_pane, "--json"]),
        "pane group add",
    );
    let grp_panes = f.env.tmux(&[
        "list-panes",
        "-t",
        &f.anchor_win,
        "-F",
        "#{pane_id}\t#{@tmuxy-group-id}",
    ]);
    let group_member = grp_panes
        .lines()
        .find_map(|line| {
            let (id, grp) = line.split_once('\t')?;
            (!grp.is_empty() && id != f.anchor_pane).then(|| id.to_string())
        })
        .expect("new group member visible in anchor window");
    f.assert_in_anchor_dir(&group_member, "pane group add");
}

#[test]
fn session_restore_preserves_anchor_dir_with_hash_and_trailing_semicolon() {
    let f = AnchorFixture::setup("startdir-restore");
    f.env.tmux(&["new-session", "-d", "-s", "keeper"]);

    assert_ok_json(
        &verb::verb_in(
            f.env.home(),
            &f.env.socket,
            None,
            &["session", "save", "work", "--json"],
        ),
        "session save",
    );
    f.env.tmux(&["kill-session", "-t", "=work"]);
    assert_ok_json(
        &verb::verb_in(
            f.env.home(),
            &f.env.socket,
            None,
            &["session", "restore", "work", "--json"],
        ),
        "session restore",
    );

    let paths = || {
        f.env.tmux(&[
            "list-panes",
            "-s",
            "-t",
            "=work",
            "-F",
            "#{?pane_start_path,#{pane_start_path},#{pane_current_path}}",
        ])
    };
    eventually("restored panes", || paths().lines().count() == 2);
    let listed: Vec<String> = paths().lines().map(String::from).collect();
    assert!(
        listed.contains(&f.focused_dir),
        "expected focused dir {:?} in {:?}",
        f.focused_dir,
        listed
    );
    assert!(
        listed.contains(&f.anchor_dir),
        "expected anchor dir {:?} in {:?}",
        f.anchor_dir,
        listed
    );
}

#[test]
fn outside_tmux_tab_and_float_inherit_caller_cwd() {
    let f = AnchorFixture::setup("startdir-outside");
    let caller = f.env.home().join("caller-dir");
    std::fs::create_dir_all(&caller).unwrap();
    let caller_dir = caller.canonicalize().unwrap().display().to_string();

    // `new-tab` invoked from outside tmux (TMUX_PANE unset) in `caller_dir`
    // must inherit `caller_dir`, not the server's focused pane directory.
    let tab_out = Command::new(env!("CARGO_BIN_EXE_tmuxy-server"))
        .args(["new-tab", "--json", "--", "outside-tab"])
        .current_dir(&caller)
        .stdin(Stdio::null())
        .env_remove("TMUX")
        .env_remove("TMUX_PANE")
        .env("HOME", f.env.home())
        .env("TMUX_SOCKET", &f.env.socket)
        .env("TMUX_TMPDIR", &f.env.tmux_tmpdir)
        .output()
        .expect("new-tab runs");
    let tab = assert_ok_json(&tab_out, "outside new-tab");
    let tab_id = tab["tabId"].as_str().unwrap().to_string();
    let tab_pane = f
        .env
        .tmux(&["display-message", "-p", "-t", &tab_id, "#{pane_id}"]);
    eventually("outside new-tab cwd", || {
        f.start_path(&tab_pane) == caller_dir
    });
    f.env.tmux(&["kill-window", "-t", &tab_id]);

    // `float` invoked from outside tmux (no `--pane` / TMUX_PANE) in
    // `caller_dir` must also inherit `caller_dir`, not `focused_dir`.
    let float_out = Command::new(env!("CARGO_BIN_EXE_tmuxy-server"))
        .args(["float", "--json", "--command", "sleep 60"])
        .current_dir(&caller)
        .stdin(Stdio::null())
        .env_remove("TMUX")
        .env_remove("TMUX_PANE")
        .env("HOME", f.env.home())
        .env("TMUX_SOCKET", &f.env.socket)
        .env("TMUX_TMPDIR", &f.env.tmux_tmpdir)
        .output()
        .expect("float runs");
    let float = assert_ok_json(&float_out, "outside float");
    let float_pane = float["paneId"].as_str().unwrap().to_string();
    eventually("outside float cwd", || {
        f.start_path(&float_pane) == caller_dir
    });
    f.env.tmux(&["kill-pane", "-t", &float_pane]);
}
