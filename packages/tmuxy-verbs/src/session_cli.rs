//! Everything here runs tmux as a subprocess. That is safe for `save` and
//! `snapshots`, which only read; `restore` creates and splits, and
//! `forget --force` kills the session, which must not run as bare subprocesses
//! while a control-mode client is attached (docs/TMUX.md) — so the CLI wraps
//! both in `tmux run-shell`, where this binary's own tmux calls become
//! tmux-internal. From a shell with nothing attached it is simply safe as it is.

use std::path::PathBuf;

use tmuxy_core::session_snapshot as snap;
use tmuxy_core::TmuxError;

use crate::cli_json::{self, Answer, EXIT_FAILED, EXIT_NO_SERVER, EXIT_TARGET, EXIT_USAGE};

fn tmux(argv: Vec<String>) -> std::future::Ready<Result<String, TmuxError>> {
    let argv: Vec<String> = argv
        .iter()
        .map(|w| tmuxy_core::TmuxLiteral::new(w).for_argv())
        .collect();
    std::future::ready(tmuxy_core::session::tmux_output(&argv))
}

#[derive(clap::Args, Debug)]
pub struct SessionArgs {
    #[command(subcommand)]
    verb: SessionVerb,
    /// Answer in JSON.
    #[arg(long, global = true)]
    json: bool,
}

#[derive(clap::Subcommand, Debug)]
enum SessionVerb {
    /// Snapshot a running session now (the autosave does this on every change).
    Save {
        /// The session. Defaults to `TMUXY_SESSION`, then `tmuxy`.
        name: Option<String>,
        /// Also keep the last N lines of every pane, replayed on restore.
        #[arg(long, value_name = "N")]
        scrollback: Option<u32>,
    },
    /// Rebuild a session from its latest snapshot. Refuses a running session.
    Restore {
        name: String,
        /// Run each pane's program instead of offering it in a banner.
        #[arg(long)]
        run: bool,
    },
    /// The sessions that have a snapshot, and when it was taken.
    Snapshots,
    /// Delete a session's snapshots. A running session keeps running unless
    /// `--force`, which kills it first.
    Forget {
        name: String,
        #[arg(long)]
        force: bool,
    },
}

fn session_exists(name: &str) -> bool {
    tmuxy_core::session::session_known(name)
}

fn dir() -> PathBuf {
    snap::default_dir()
}

fn fail(answer: &Answer, message: &str) -> ! {
    answer.exit(EXIT_FAILED, message)
}

fn forget_session(
    dir: &std::path::Path,
    name: &str,
    force: bool,
    is_running: impl FnOnce(&str) -> bool,
    kill: impl FnOnce(&str) -> Result<(), TmuxError>,
    gc: impl FnOnce(),
) -> Result<usize, (i32, String)> {
    if !tmuxy_core::session::is_safe_session_name(name) {
        return Err((EXIT_USAGE, format!("not a usable session name: {name:?}")));
    }
    if !snap::has_snapshots(dir, name) {
        return Err((EXIT_FAILED, format!("no snapshot for {name:?}")));
    }
    if is_running(name) {
        if !force {
            return Err((
                EXIT_FAILED,
                format!("session {name:?} is running; --force kills it first, or kill it yourself"),
            ));
        }
        kill(name).map_err(|e| (EXIT_FAILED, e.to_string()))?;
        gc();
    }
    let removed = snap::forget(dir, name);
    if removed == 0 {
        return Err((EXIT_FAILED, format!("no snapshot for {name:?}")));
    }
    Ok(removed)
}

pub async fn run(args: SessionArgs) {
    let answer = &Answer::new(args.json);
    match args.verb {
        SessionVerb::Save { name, scrollback } => {
            let name = name.unwrap_or_else(tmuxy_core::session::session_name);
            if !tmuxy_core::session::is_safe_session_name(&name) {
                answer.exit(EXIT_USAGE, &format!("not a usable session name: {name:?}"));
            }
            if let Err(TmuxError::Command { message, .. }) = tmuxy_core::session::tmux_output(&[
                "has-session".to_string(),
                "-t".to_string(),
                tmuxy_core::session::exact_session_target(&name),
            ]) {
                if tmuxy_core::session::is_no_server(&message) {
                    answer.exit(
                        EXIT_NO_SERVER,
                        &format!(
                            "no tmux server on socket '{}'",
                            tmuxy_core::session::tmux_socket()
                        ),
                    );
                }
                answer.exit(EXIT_TARGET, &format!("no running session called {name:?}"));
            }
            let mut snapshot = snap::take(&name, tmux)
                .await
                .unwrap_or_else(|e| fail(answer, &e.to_string()))
                .snapshot;
            if let Some(lines) = scrollback {
                snap::attach_scrollback(&mut snapshot, lines, tmux).await;
            }
            let written = match snap::write(&dir(), &snapshot) {
                Ok(Some(path)) => path.display().to_string(),
                Ok(None) => "unchanged".to_string(),
                Err(e) => fail(answer, &e.to_string()),
            };
            answer.done(&[("output", cli_json::string(&written))], &written);
        }
        SessionVerb::Restore { name, run } => {
            if run && !std::io::IsTerminal::is_terminal(&std::io::stdin()) {
                fail(
                    answer,
                    "--run needs a terminal; without it each command is offered in its pane",
                );
            }
            let running = session_exists(&name);
            let (snapshot, options) =
                snap::named_restore(&name, running, run).unwrap_or_else(|e| fail(answer, &e.error));
            snap::apply(&snapshot, &options, tmux)
                .await
                .unwrap_or_else(|e| fail(answer, &e.to_string()));
            answer.done(&[], &name);
        }
        SessionVerb::Snapshots => {
            let snapshots: Vec<(String, String, &str)> = snap::list(&dir())
                .into_iter()
                .map(|(name, saved_at)| {
                    let state = if session_exists(&name) {
                        "running"
                    } else {
                        "exited"
                    };
                    (name, snap::stamp(saved_at), state)
                })
                .collect();
            if answer.is_json() {
                let rows: Vec<serde_json::Value> = snapshots
                    .iter()
                    .map(|(name, saved, state)| {
                        serde_json::json!({ "name": name, "saved": saved, "state": state })
                    })
                    .collect();
                println!("{}", serde_json::Value::from(rows));
            } else {
                for (name, saved, state) in snapshots {
                    println!("{name}\t{saved}\t{state}");
                }
            }
        }
        SessionVerb::Forget { name, force } => {
            let removed = forget_session(
                &dir(),
                &name,
                force,
                session_exists,
                |n| {
                    tmuxy_core::session::tmux_output(&[
                        "kill-session".to_string(),
                        "-t".to_string(),
                        tmuxy_core::session::exact_session_target(n),
                    ])
                    .map(|_| ())
                },
                crate::group_cli::gc_quiet,
            )
            .unwrap_or_else(|(code, e)| answer.exit(code, &e));
            answer.done(&[("removed", removed.to_string())], &removed.to_string());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn scratch_dir(tag: &str) -> PathBuf {
        static N: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "tmuxy-session-cli-{tag}-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn run_forget(with_snapshot: bool) -> (Result<usize, (i32, String)>, bool, bool) {
        let dir = scratch_dir(if with_snapshot { "with" } else { "none" });
        if with_snapshot {
            std::fs::write(dir.join("work.latest.json"), "{}").unwrap();
        }
        let (killed, swept) = (Cell::new(false), Cell::new(false));
        let res = forget_session(
            &dir,
            "work",
            true,
            |_| true,
            |_| {
                killed.set(true);
                Ok(())
            },
            || swept.set(true),
        );
        let _ = std::fs::remove_dir_all(&dir);
        (res, killed.get(), swept.get())
    }

    #[test]
    fn forget_force_with_no_snapshot_does_not_kill_running_session() {
        let (res, killed, swept) = run_forget(false);
        let (code, err) = res.unwrap_err();
        assert_eq!(code, EXIT_FAILED);
        assert!(err.contains("no snapshot"), "unexpected error: {err}");
        assert!(!killed, "killed running session despite no snapshot");
        assert!(!swept, "ran gc despite no kill");
    }

    #[test]
    fn forget_force_with_snapshot_kills_sweeps_and_removes() {
        let (res, killed, swept) = run_forget(true);
        assert_eq!(res.unwrap(), 1);
        assert!(killed);
        assert!(swept);
    }
}
