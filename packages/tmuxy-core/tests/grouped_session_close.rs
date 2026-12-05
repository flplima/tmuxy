//! Closing one member of a session group leaves the other member's client
//! alone, against a real tmux on a scratch socket. The desktop's second
//! window is a control client on `<base>+2`; closing it kills that session
//! through the first window's connection and detaches its own client. When
//! the kill lands first, the closing client has no session left, and a bare
//! `detach-client` resolves to the best client tmux can find: the first
//! window's, which then reconnected with a new client and flashed empty.
//! Its own binary, since the socket is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tmuxy_core::control_mode::MonitorCommand;

mod common;

#[tokio::test]
async fn closing_a_killed_group_member_detaches_only_its_own_client() {
    let server = common::ScratchServer::process_wide("group-close");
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
    let first = server.attach("work", false).await;
    server.tmux(&["new-session", "-d", "-s", "work+2", "-t", "work"]);
    let mut second = server.attach("work+2", false).await;

    let clients = || {
        server.tmux(&[
            "list-clients",
            "-F",
            "#{client_pid} #{client_tty} #{session_name}",
        ])
    };
    let client_on = |listing: &str, session: &str| {
        listing
            .lines()
            .find(|line| line.ends_with(&format!(" {session}")))
            .map(|line| line.rsplit_once(' ').unwrap().0.to_string())
    };
    let before = clients();
    let first_client = client_on(&before, "work").expect("the first member's client");
    assert!(client_on(&before, "work+2").is_some(), "{before}");

    // The window closes: its session is killed and its client detached, the
    // two in flight together, so tmux runs the kill before the detach. Sent
    // back to back on the closing connection, that order holds every run.
    second
        .send(MonitorCommand::RunCommand {
            command: "kill-session -t '=work+2'".to_string(),
        })
        .await;
    second.send(MonitorCommand::Shutdown).await;
    tokio::time::timeout(Duration::from_secs(10), second.finished())
        .await
        .expect("the closed member's monitor ends");

    let after = clients();
    assert_eq!(
        client_on(&after, "work").as_deref(),
        Some(first_client.as_str()),
        "the first member keeps its client: before {before:?}, after {after:?}"
    );
    assert!(client_on(&after, "work+2").is_none(), "{after}");
    let still = first.ask("display-message -p '#{session_name}'").await;
    assert!(
        still.error.is_none() && still.output.trim() == "work",
        "the first member's connection still answers: {still:?}"
    );
}
