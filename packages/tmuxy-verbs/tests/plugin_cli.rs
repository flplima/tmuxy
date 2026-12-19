//! Integration tests for `tmuxy plugin` commands via the `tmuxy-verbs` binary.
//! Every test runs against a scratch home, local `file://` git repositories and
//! an isolated socket path (or stub `TMUX_BIN`), never touching a real tmux
//! server or real config.

#![cfg(feature = "native")]
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

struct Scratch {
    base: PathBuf,
}

impl Scratch {
    fn new(tag: &str) -> Self {
        let base = std::env::temp_dir().join(format!(
            "tmuxy-verbs-plugin-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(base.join("home/.config/tmuxy")).unwrap();
        Scratch { base }
    }

    fn path(&self, rel: &str) -> PathBuf {
        self.base.join(rel)
    }

    fn plugin(&self, args: &[&str]) -> Output {
        self.plugin_with(args, &[])
    }

    fn plugin_with(&self, args: &[&str], env: &[(&str, &Path)]) -> Output {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_tmuxy-verbs"));
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // Detach from any controlling terminal so the install gate fails closed.
            unsafe {
                cmd.pre_exec(|| {
                    libc::setsid();
                    Ok(())
                });
            }
        }
        cmd.arg("plugin")
            .args(args)
            .env("HOME", self.path("home"))
            .env("XDG_CONFIG_HOME", self.path("home/.config"))
            .env("TMUXY_STATE_DIR", self.path("state"))
            .env(
                "TMUXY_PLUGIN_GIT_BASE",
                format!("file://{}", self.path("remote").display()),
            )
            .env("TMUX_SOCKET", self.path("no-such-socket"))
            .env("TMUXY_PLUGIN_INDEX", self.path("index.json"))
            .env_remove("TMUX")
            .env_remove("TMUX_PANE")
            .envs(env.iter().copied())
            .current_dir(self.path("home"))
            .stdin(Stdio::null())
            .output()
            .unwrap()
    }

    fn lockfile(&self) -> serde_json::Value {
        let text = std::fs::read_to_string(self.path("home/.config/tmuxy/plugins.json")).unwrap();
        serde_json::from_str(&text).unwrap()
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.base);
    }
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "-c",
            "init.defaultBranch=main",
        ])
        .args(args)
        .current_dir(dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn repo(s: &Scratch, owner: &str, name: &str, files: &[(&str, &str, bool)]) -> String {
    let dir = s.path(&format!("remote/{owner}/{name}.git"));
    std::fs::create_dir_all(&dir).unwrap();
    git(&dir, &["init", "-q"]);
    git(&dir, &["config", "uploadpack.allowAnySHA1InWant", "true"]);
    for (rel, text, exec) in files {
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        #[cfg(unix)]
        if *exec {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    git(&dir, &["add", "-A"]);
    git(&dir, &["commit", "-q", "-m", "plugin"]);
    git(&dir, &["rev-parse", "HEAD"])
}

fn stdout(out: &Output) -> String {
    String::from_utf8_lossy(&out.stdout).into_owned()
}

fn stderr(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

fn manifest(name: &str, extra: &str) -> String {
    format!(
        "[plugin]\napi = 1\nname = \"{name}\"\nversion = \"1.0.0\"\n{extra}\n\n\
         [[actions]]\nid = \"run\"\ntitle = \"Run {name}\"\ncommand = [\"bin/run\"]\n"
    )
}

const RUN_SCRIPT: &str = "#!/bin/sh\necho ran\n";

#[test]
fn a_dependency_in_the_same_repo_at_the_same_commit_installs_both() {
    let s = Scratch::new("same-repo-dep");
    let a_manifest = manifest(
        "alpha",
        "depends = [{ name = \"beta\", source = \"someone/mono/b\" }]",
    );
    let b_manifest = manifest("beta", "");
    let sha = repo(
        &s,
        "someone",
        "mono",
        &[
            ("a/tmuxy-plugin.toml", &a_manifest, false),
            ("a/bin/run", RUN_SCRIPT, true),
            ("b/tmuxy-plugin.toml", &b_manifest, false),
            ("b/bin/run", RUN_SCRIPT, true),
        ],
    );

    let out = s.plugin(&["install", "someone/mono/a", "--yes", "--sha", &sha]);
    assert!(out.status.success(), "{}", stderr(&out));
    assert!(stdout(&out).contains("installed beta (a dependency of alpha)"));
    let lock = s.lockfile();
    let pinned: Vec<(String, String)> = lock["plugins"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            (
                e["name"].as_str().unwrap().into(),
                e["sha"].as_str().unwrap().into(),
            )
        })
        .collect();
    assert_eq!(
        pinned,
        vec![("alpha".into(), sha.clone()), ("beta".into(), sha.clone())]
    );
    for name in ["alpha", "beta"] {
        let p = s.plugin(&["path", name]);
        assert!(p.status.success(), "{name}: {}", stderr(&p));
        let root = PathBuf::from(stdout(&p).trim());
        assert!(
            root.join("tmuxy-plugin.toml").is_file(),
            "{name} missing manifest at {}",
            root.display()
        );
    }
}

fn commit_file(s: &Scratch, owner: &str, name: &str, rel: &str, text: &str) -> String {
    let dir = s.path(&format!("remote/{owner}/{name}.git"));
    let path = dir.join(rel);
    std::fs::write(&path, text).unwrap();
    git(&dir, &["add", "-A"]);
    git(&dir, &["commit", "-q", "-m", "update"]);
    git(&dir, &["rev-parse", "HEAD"])
}

fn logging_tmux(s: &Scratch, log_name: &str) -> (PathBuf, PathBuf) {
    let log = s.path(log_name);
    let script = s.path(&format!("tmux-{log_name}"));
    std::fs::write(
        &script,
        format!(
            "#!/bin/sh\nprintf '%s\\n' \"$*\" >> '{}'\nexit 0\n",
            log.display()
        ),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    (script, log)
}

#[test]
fn a_partial_update_refreshes_updated_plugins_and_reports_failures() {
    let s = Scratch::new("update-partial");
    let one_v1 = repo(
        &s,
        "someone",
        "one",
        &[
            ("tmuxy-plugin.toml", &manifest("one", ""), false),
            ("bin/run", RUN_SCRIPT, true),
        ],
    );
    let two_v1 = repo(
        &s,
        "someone",
        "two",
        &[
            ("tmuxy-plugin.toml", &manifest("two", ""), false),
            ("bin/run", RUN_SCRIPT, true),
        ],
    );
    assert!(s
        .plugin(&["install", "someone/one", "--yes", "--sha", &one_v1])
        .status
        .success());
    assert!(s
        .plugin(&["install", "someone/two", "--yes", "--sha", &two_v1])
        .status
        .success());

    let one_v2 = commit_file(
        &s,
        "someone",
        "one",
        "tmuxy-plugin.toml",
        &format!(
            "{}\n[[keys]]\nkey = \"M-F9\"\naction = \"run\"\n",
            manifest("one", "")
        ),
    );
    let _two_v2 = commit_file(
        &s,
        "someone",
        "two",
        "tmuxy-plugin.toml",
        &format!(
            "{}\n[[keys]]\nkey = \"M-F10\"\naction = \"run\"\n",
            manifest("two", "")
        ),
    );

    let (tmux, log) = logging_tmux(&s, "update.log");
    let out = s.plugin_with(
        &["update", "--yes", "--sha", &one_v2, "--json"],
        &[("TMUX_BIN", tmux.as_path())],
    );
    assert_eq!(out.status.code(), Some(1), "{}", stdout(&out));
    let json: serde_json::Value = serde_json::from_str(&stdout(&out)).unwrap();
    assert_eq!(json["ok"], false, "{json}");
    assert_eq!(json["code"], 1, "{json}");
    assert_eq!(json["updated"], serde_json::json!(["one"]), "{json}");
    let err = json["error"].as_str().unwrap();
    assert!(
        !err.contains("nothing installed"),
        "misleading error after partial update: {err}"
    );
    assert!(err.contains("two"), "missing failed plugin name: {err}");
    let failed = json["failed"].as_array().expect("failed list in JSON");
    assert_eq!(failed.len(), 1, "{json}");
    assert_eq!(failed[0]["name"], "two", "{json}");

    let tmux_log = std::fs::read_to_string(&log).unwrap_or_default();
    assert!(
        tmux_log.contains("M-F9") && tmux_log.contains("@tmuxy-plugins"),
        "refresh did not run after partial update:\n{tmux_log}"
    );
}
