//! A tab picked in one member of a session group moves that member, against
//! a real tmux on a scratch socket. The desktop's second window is a second
//! control client on `<base>+2`, grouped with the base session: both hold
//! every window, and tmux resolves a bare `select-window -t @N` to the member
//! active last — the one attached later — never to the client that sent it.
//! A tab click in the first window used to move the second's. Its own
//! binary, since the socket is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

mod common;

#[tokio::test]
async fn a_tab_picked_in_one_group_member_moves_that_member_alone() {
    let server = common::ScratchServer::process_wide("group-select");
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
    server.tmux(&["new-window", "-d", "-t", "work:"]);
    let first = server.attach("work", false).await;
    // The second window joins later, so its member is the one active last.
    server.tmux(&["new-session", "-d", "-s", "work+2", "-t", "work"]);
    let second = server.attach("work+2", false).await;

    let current = |session: &str| {
        server.tmux(&[
            "display-message",
            "-p",
            "-t",
            &format!("={session}:"),
            "#{window_id}",
        ])
    };
    let ids = server.tmux(&["list-windows", "-t", "=work:", "-F", "#{window_id}"]);
    let start = current("work");
    let picked = ids
        .lines()
        .find(|id| *id != start)
        .expect("a second tab")
        .to_string();
    assert_eq!(current("work+2"), start, "both members start on one tab");

    // What a tab click sends, routed the way every client mutation is, on the
    // first window's own connection with its own session.
    tmuxy_core::host::run_with_output(
        &first.tx,
        &format!("select-window -t {picked}"),
        "work",
        None,
    )
    .await
    .expect("the select runs");

    common::wait_until(
        "the first member on the picked tab",
        Duration::from_secs(10),
        || {
            let done = current("work") == picked;
            async move { done }
        },
    )
    .await;
    assert_eq!(current("work+2"), start, "the other member moved with it");
    drop(second);
}
