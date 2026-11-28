//! A tmuxy started from inside a tmux pane (a supervisor restarted from a
//! shell there keeps that pane's `TMUX`) still attaches, against a real tmux
//! on a scratch socket. tmux calls a client nested, and refuses it, when it
//! has `TMUX` set and its tty is one a pane records: a dead pane kept by
//! `remain-on-exit` still records the pty it gave back, and the next pty
//! opened, the control-mode client's, gets that number. Its own binary,
//! since the socket and `TMUX` are process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, Instant};

use tmuxy_core::control_mode::ControlModeConnection;

mod common;

#[tokio::test]
async fn a_tmuxy_started_inside_a_tmux_pane_attaches_past_a_dead_pane() {
    let server = common::ScratchServer::process_wide("nested-test");
    server.tmux(&["-f", "/dev/null", "new-session", "-d", "-s", "work"]);
    server.tmux(&["set-option", "-g", "remain-on-exit", "on"]);
    let dead = server.tmux(&["split-window", "-d", "-P", "-F", "#{pane_id}", "true"]);
    let deadline = Instant::now() + Duration::from_secs(10);
    while server.tmux(&["display-message", "-p", "-t", &dead, "#{pane_dead}"]) != "1" {
        assert!(Instant::now() < deadline, "pane {dead} never died");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    // What a shell in one of this server's panes exports.
    let socket_path = server.tmux(&["display-message", "-p", "#{socket_path}"]);
    let pid = server.tmux(&["display-message", "-p", "#{pid}"]);
    std::env::set_var("TMUX", format!("{socket_path},{pid},0"));
    std::env::set_var("TMUX_PANE", "%0");

    let attach = ControlModeConnection::connect("work", None, None, false, None, None).await;
    assert!(
        attach.is_ok(),
        "attach from inside a tmux pane failed: {:?}",
        attach.as_ref().err()
    );
}
