//! Quitting tmuxy gives the windows back to plain tmux, against a real tmux
//! on a scratch socket (M19). tmuxy sizes every window itself (`window-size
//! manual`); a `tmux attach` after a quit kept that size, cut off at the edge
//! of a smaller terminal. The last tmuxy to let go of the session unsets it;
//! one that lets go while another tmuxy still shows the session does not.
//! The tab keeps its blank border row, so letting go resizes no pane.
//! Its own binary, since the socket is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tmuxy_core::control_mode::MonitorCommand;

mod common;

const PLAIN_COLS: u16 = 100;
const PLAIN_ROWS: u16 = 30;

#[tokio::test]
async fn the_last_tmuxy_to_quit_leaves_a_plain_attach_sized_to_its_terminal() {
    let server = common::ScratchServer::process_wide("quit-release");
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
    ]);
    let mut first = server.attach("work", false).await;
    let mut second = server.attach("work", false).await;
    for monitor in [&first, &second] {
        monitor.state().await;
        monitor
            .send(MonitorCommand::ResizeWindow {
                cols: 120,
                rows: 40,
            })
            .await;
    }
    let size = "display-message -p -t work '#{window_width}x#{window_height}'";
    common::wait_until("tmuxy's size", Duration::from_secs(10), || async {
        second.ask(size).await.output.trim() == "120x40"
    })
    .await;

    // One tmuxy lets go while the other still shows the session: kept.
    first.send(MonitorCommand::Shutdown).await;
    tokio::time::timeout(Duration::from_secs(10), first.finished())
        .await
        .expect("the first monitor ends");
    let kept = second
        .ask("show-options -wv -t work window-size")
        .await
        .output;
    assert_eq!(kept.trim(), "manual", "released under the other tmuxy");

    // The last one lets go: given back, and no program in it resized.
    let pane = [
        "display-message",
        "-p",
        "-t",
        "work",
        "#{pane_width}x#{pane_height}",
    ];
    let held = server.tmux(&pane);
    second.send(MonitorCommand::Shutdown).await;
    tokio::time::timeout(Duration::from_secs(10), second.finished())
        .await
        .expect("the second monitor ends");
    assert_eq!(server.tmux(&pane), held, "letting go resized the pane");

    // No status line (tmuxy's default config turns it on), so the plain
    // client's window is its whole terminal.
    server.tmux(&["set-option", "-g", "status", "off"]);
    let (pty, pts) = pty_process::open().expect("a pty");
    pty.resize(pty_process::Size::new(PLAIN_ROWS, PLAIN_COLS))
        .expect("the pty is sized");
    let mut plain = tmuxy_core::process::pty_command(tmuxy_core::session::tmux_path(), None)
        .args(["-L", &server.socket, "attach-session", "-t", "work"])
        .env_remove("TMUX")
        .env_remove("TMUX_PANE")
        .env("TERM", "xterm-256color")
        .spawn(pts)
        .expect("a plain tmux client");

    let wanted = format!("{PLAIN_COLS}x{PLAIN_ROWS}");
    let seen = || {
        server.tmux(&[
            "display-message",
            "-p",
            "-t",
            "work",
            "#{window_width}x#{window_height}",
        ])
    };
    common::wait_until(
        "the plain client's size, not tmuxy's, on the window",
        Duration::from_secs(10),
        || async { seen() == wanted },
    )
    .await;
    let _ = plain.start_kill();
    let _ = plain.wait().await;
    drop(pty);
}
