//! Harness for running the real `packages/tmuxy-cli/bin/tmuxy-cli` script
//! against either an empty private tmux socket or a real private `ScratchServer`,
//! with `TMUXY_SERVER_BIN` wired to the built `tmuxy-server` binary.

#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

#[path = "../../../tmuxy-core/tests/common/scratch.rs"]
mod scratch;

pub fn cli_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../tmuxy-cli/bin/tmuxy-cli")
}

pub struct CliEnv {
    server: Option<scratch::ScratchServer>,
    owned_home: Option<PathBuf>,
    pub socket: String,
    pub tmux_tmpdir: PathBuf,
    work_dir: PathBuf,
}

impl CliEnv {
    /// A private scratch environment whose `TMUX_SOCKET` and `TMUX_TMPDIR`
    /// have no running tmux server.
    pub fn without_server(tag: &str) -> Self {
        let id = format!("tmuxy-cli-ct-none-{tag}-{}", std::process::id());
        let home = std::env::temp_dir().join(&id);
        let _ = std::fs::remove_dir_all(&home);
        let tmux_tmpdir = home.join("tmux-tmp");
        let work_dir = home.join("work");
        std::fs::create_dir_all(&tmux_tmpdir).unwrap();
        std::fs::create_dir_all(&work_dir).unwrap();
        Self {
            server: None,
            owned_home: Some(home),
            socket: id,
            tmux_tmpdir,
            work_dir,
        }
    }

    /// A private `ScratchServer` running real tmux with session `work`.
    pub fn with_server(tag: &str) -> Self {
        let server = scratch::ScratchServer::with_session(&format!("cli-ct-{tag}"), 120, 40);
        let socket_path = server.tmux(&["display-message", "-p", "#{socket_path}"]);
        let tmux_tmpdir = Path::new(&socket_path)
            .parent()
            .and_then(Path::parent)
            .expect("socket_path has tmux-<uid>/<socket> layout")
            .to_path_buf();
        let work_dir = server.home.join("work");
        std::fs::create_dir_all(&work_dir).unwrap();
        let socket = server.socket.clone();
        Self {
            server: Some(server),
            owned_home: None,
            socket,
            tmux_tmpdir,
            work_dir,
        }
    }

    pub fn home(&self) -> &Path {
        match (&self.server, &self.owned_home) {
            (Some(s), _) => &s.home,
            (_, Some(h)) => h,
            _ => unreachable!(),
        }
    }

    pub fn tmux(&self, args: &[&str]) -> String {
        self.server
            .as_ref()
            .expect("CliEnv has a running ScratchServer")
            .tmux(args)
    }

    pub fn initial_pane(&self) -> String {
        self.tmux(&["display-message", "-p", "-t", "work:0", "#{pane_id}"])
    }

    /// Run `tmuxy-cli` with every ambient tmux/tmuxy variable scrubbed and
    /// pinned to this scratch environment.
    pub fn cli(&self, args: &[&str]) -> Output {
        self.cli_with_env(args, &[])
    }

    /// [`CliEnv::cli`] with extra environment overrides (e.g. `LC_ALL=C`).
    pub fn cli_with_env(&self, args: &[&str], extra_env: &[(&str, &str)]) -> Output {
        let home = self.home();
        let mut cmd = Command::new(cli_path());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // Start in a new session with no controlling tty so no command can
            // block on /dev/tty.
            unsafe {
                cmd.pre_exec(|| {
                    libc::setsid();
                    Ok(())
                });
            }
        }
        cmd.args(args)
            .current_dir(&self.work_dir)
            .stdin(Stdio::null())
            .env_remove("TMUX")
            .env_remove("TMUX_PANE")
            .env_remove("TMUX_BIN")
            .env_remove("TMUXY_PASSWORD")
            .env_remove("TMUXY_DATA_DIR")
            .env_remove("TMUXY_STATE_DIR")
            .env_remove("TMUXY_SESSION")
            .env("TMUX_SOCKET", &self.socket)
            .env("TMUX_TMPDIR", &self.tmux_tmpdir)
            .env("HOME", home)
            .env("XDG_CONFIG_HOME", home.join("config"))
            .env("XDG_DATA_HOME", home.join("data"))
            .env("TMUXY_DATA_DIR", home.join("data"))
            .env("TMUXY_STATE_DIR", home.join("state"))
            .env("TMUXY_SERVER_BIN", env!("CARGO_BIN_EXE_tmuxy-server"))
            .env("TMUXY_SERVER_SUBCOMMAND", "");
        for (k, v) in extra_env {
            cmd.env(k, v);
        }
        cmd.output().expect("tmuxy-cli executes")
    }

    /// Link a minimal local plugin (`probe`) declaring one action (`probe:go`)
    /// and one `pane.close` guard so `plugin action` and `plugin guard` reach
    /// tmux instead of short-circuiting before any tmux call.
    pub fn install_probe_plugin(&self) {
        let dir = self.home().join("probe-plugin");
        let bin = dir.join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(
            dir.join("tmuxy-plugin.toml"),
            concat!(
                "[plugin]\n",
                "api = 1\n",
                "name = \"probe\"\n",
                "version = \"0.1.0\"\n",
                "description = \"contract test probe\"\n",
                "\n",
                "[[actions]]\n",
                "id = \"go\"\n",
                "title = \"Go\"\n",
                "surface = \"split\"\n",
                "command = [\"bin/go\"]\n",
                "\n",
                "[[guards]]\n",
                "id = \"check\"\n",
                "on = \"pane.close\"\n",
                "command = [\"bin/guard\"]\n",
            ),
        )
        .unwrap();
        for name in ["go", "guard"] {
            let script = bin.join(name);
            std::fs::write(&script, "#!/bin/sh\nexit 0\n").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
        }
        let dir_str = dir.to_str().unwrap();
        let out = self.cli(&["plugin", "install", "--path", dir_str, "--yes", "--json"]);
        assert_ok_json(&out, "install probe plugin");
    }
}

impl Drop for CliEnv {
    fn drop(&mut self) {
        if let Some(home) = &self.owned_home {
            let _ = std::fs::remove_dir_all(home);
        }
    }
}

pub fn stdout(out: &Output) -> String {
    String::from_utf8_lossy(&out.stdout).into_owned()
}

pub fn stderr(out: &Output) -> String {
    String::from_utf8_lossy(&out.stderr).into_owned()
}

/// Parse stdout and assert it holds exactly one valid JSON value (no extra
/// lines, no duplicate JSON objects, no stray plain text).
pub fn parse_single_json(out: &Output, label: &str) -> serde_json::Value {
    let raw = stdout(out);
    let trimmed = raw.trim();
    assert!(
        !trimmed.is_empty(),
        "[{label}] expected one JSON value on stdout, got empty stdout (code={:?}, stderr={:?})",
        out.status.code(),
        stderr(out)
    );
    let mut stream = serde_json::Deserializer::from_str(trimmed).into_iter::<serde_json::Value>();
    let first = stream.next().unwrap_or_else(|| {
        panic!(
            "[{label}] stdout did not yield a JSON value: {raw:?} (stderr={:?})",
            stderr(out)
        )
    });
    let value = first.unwrap_or_else(|e| {
        panic!(
            "[{label}] stdout is not valid JSON ({e}): {raw:?} (code={:?}, stderr={:?})",
            out.status.code(),
            stderr(out)
        )
    });
    assert!(
        stream.next().is_none(),
        "[{label}] stdout had more than one JSON value or trailing text: {raw:?}"
    );
    value
}

pub fn assert_failure_json(out: &Output, expected_code: i32, label: &str) -> serde_json::Value {
    assert_eq!(
        out.status.code(),
        Some(expected_code),
        "[{label}] wrong exit code: stdout={:?} stderr={:?}",
        stdout(out),
        stderr(out)
    );
    let val = parse_single_json(out, label);
    assert!(val.is_object(), "[{label}] expected JSON object: {val}");
    assert_eq!(val["ok"], false, "[{label}] expected ok:false: {val}");
    assert_eq!(
        val["code"], expected_code,
        "[{label}] expected code:{expected_code}: {val}"
    );
    let err = val["error"].as_str().unwrap_or("");
    assert!(
        !err.trim().is_empty(),
        "[{label}] expected non-empty error string: {val}"
    );
    val
}

pub fn assert_ok_json(out: &Output, label: &str) -> serde_json::Value {
    assert_eq!(
        out.status.code(),
        Some(0),
        "[{label}] expected exit 0: stdout={:?} stderr={:?}",
        stdout(out),
        stderr(out)
    );
    let val = parse_single_json(out, label);
    assert!(val.is_object(), "[{label}] expected JSON object: {val}");
    assert_eq!(val["ok"], true, "[{label}] expected ok:true: {val}");
    val
}

pub fn assert_valid_json(out: &Output, label: &str) -> serde_json::Value {
    assert_eq!(
        out.status.code(),
        Some(0),
        "[{label}] expected exit 0: stdout={:?} stderr={:?}",
        stdout(out),
        stderr(out)
    );
    parse_single_json(out, label)
}
