//! A pane tmux paused for the monitor is read again once it is resumed,
//! against a real tmux on a scratch socket.
//!
//! tmux pauses a pane for a control client (`pause-after`) that is five
//! seconds behind on it while something else keeps the pane flowing: a
//! terminal client on the same session. It drops the output it held for that
//! client, and a resume restarts the stream from the pane's current output,
//! so what the pane printed in between reaches the monitor only through a
//! capture. The window's size settles before the stall: a resize is a reason
//! of its own to capture a pane, and one landing right after the resume
//! would hide a missing capture.
//!
//! Its own binary, since the socket is process-wide.

// A test's own fixtures and helper processes: clippy.toml's bans hold for
// what ships.
#![allow(clippy::disallowed_methods)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, Instant};

mod common;

fn screen(state: &tmuxy_core::TmuxState, pane: &str) -> String {
    let pane = state
        .panes
        .iter()
        .find(|p| p.tmux_id.as_str() == pane)
        .expect("the pane is in the state");
    pane.content
        .iter()
        .map(|row| {
            row.iter()
                .map(|cell| cell.char.as_str())
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn size_of(state: &tmuxy_core::TmuxState, pane: &str) -> String {
    state
        .panes
        .iter()
        .find(|p| p.tmux_id.as_str() == pane)
        .map(|p| format!("{}x{}", p.width, p.height))
        .unwrap_or_default()
}

/// A terminal client on `session`, on a pty of its own that a thread of its
/// own drains (the test's runtime is stalled on purpose). It ends with the
/// server.
fn terminal_client(server: &common::ScratchServer, session: &str) {
    let tmux = tmuxy_core::session::local_tmux_on(&server.socket);
    let program = tmux.get_program().to_owned();
    let mut args: Vec<_> = tmux.get_args().map(|a| a.to_owned()).collect();
    args.extend([
        "attach-session".into(),
        "-t".into(),
        format!("={session}").into(),
    ]);
    std::thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async move {
            use tokio::io::AsyncReadExt;
            let (mut pty, pts) = pty_process::open().unwrap();
            pty.resize(pty_process::Size::new(24, 80)).unwrap();
            let _client = pty_process::Command::new(program)
                .args(args)
                .env("TERM", "xterm-256color")
                .env_remove("TMUX")
                .env_remove("TMUX_PANE")
                .spawn(pts)
                .unwrap();
            let mut sink = vec![0u8; 1 << 16];
            while matches!(pty.read(&mut sink).await, Ok(n) if n > 0) {}
        });
    });
}

#[tokio::test]
async fn a_pane_paused_while_the_monitor_was_behind_shows_what_tmux_shows() {
    let server = common::ScratchServer::process_wide("paused-pane");
    let tmux = tmuxy_core::session::local_tmux_on(&server.socket);
    let tmux = tmux.get_program().to_string_lossy();
    // Waits for `go`, prints 3 MB of lines at once, is quiet for six seconds,
    // prints two more lines, says `done`, and stays.
    let program = format!(
        "sh -c '{tmux} wait-for go; \
         head -c 3000000 /dev/zero | tr \"\\000\" x | fold -w 60; \
         sleep 6; echo TRIGGER; echo END-OF-RUN; {tmux} wait-for -S done; exec sleep 600'"
    );
    server.tmux(&[
        "-f",
        "/dev/null",
        "new-session",
        "-d",
        "-s",
        "work",
        "-x",
        "80",
        "-y",
        "24",
        &program,
    ]);
    let pane = server.tmux(&["list-panes", "-t", "=work:", "-F", "#{pane_id}"]);

    let monitor = server.attach("work", false).await;
    monitor.state().await;
    terminal_client(&server, "work");
    common::wait_until(
        "the terminal client on the session",
        Duration::from_secs(10),
        || {
            let clients = server.tmux(&["list-clients", "-F", "#{client_control_mode}"]);
            async move { clients.lines().any(|l| l == "0") }
        },
    )
    .await;
    // The size settles: the monitor and the server agree on it for two
    // seconds running.
    let agreeing_since = std::cell::Cell::new(None::<Instant>);
    common::wait_until(
        "the window's size to settle",
        Duration::from_secs(30),
        || {
            let size = server.tmux(&[
                "display-message",
                "-p",
                "-t",
                &pane,
                "#{pane_width}x#{pane_height}",
            ]);
            let (monitor, pane, since) = (&monitor, &pane, &agreeing_since);
            async move {
                let agrees = size_of(&monitor.state().await, pane) == size;
                since.set(agrees.then(|| since.get().unwrap_or_else(Instant::now)));
                since
                    .get()
                    .is_some_and(|t| t.elapsed() >= Duration::from_secs(2))
            }
        },
    )
    .await;

    // The monitor falls behind: nothing on this current-thread runtime runs
    // until the pane has printed it all, as for a stopped or starved process.
    server.tmux(&["wait-for", "-S", "go"]);
    server.tmux(&["wait-for", "done"]);

    let truth = || server.tmux(&["capture-pane", "-p", "-t", &pane]);
    common::wait_until(
        "tmux's own screen showing the end of the run",
        Duration::from_secs(30),
        || {
            let done = truth().contains("END-OF-RUN");
            async move { done }
        },
    )
    .await;
    common::wait_until(
        "the monitor's screen showing the end of the run",
        Duration::from_secs(30),
        || async { screen(&monitor.state().await, &pane).contains("END-OF-RUN") },
    )
    .await;
}
