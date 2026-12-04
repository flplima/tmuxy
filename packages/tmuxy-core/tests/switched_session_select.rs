//! A tab picked after the client switched session is selected in the session
//! it switched to, against a real tmux on a scratch socket. The desktop's
//! session menu moves its one control client with `switch-client`; the
//! window a click selects is pinned to the client's session (X13), and pinned
//! to the session it attached to, the click named a window that session does
//! not hold and failed. A session made elsewhere moves nothing: tmux tells a
//! client of its own session change alone. Its own binary, since the socket
//! is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

mod common;

#[tokio::test]
async fn a_tab_picked_after_a_switch_client_is_selected_in_the_session_switched_to() {
    let server = common::ScratchServer::process_wide("switched-select");
    for session in ["home", "away"] {
        server.tmux(&[
            "-f",
            "/dev/null",
            "new-session",
            "-d",
            "-s",
            session,
            "-x",
            "80",
            "-y",
            "24",
        ]);
        server.tmux(&["new-window", "-d", "-t", &format!("={session}:")]);
    }
    let monitor = server.attach("home", false).await;
    monitor.state().await;
    let current = |session: &str| {
        server.tmux(&[
            "display-message",
            "-p",
            "-t",
            &format!("={session}:"),
            "#{window_id}",
        ])
    };

    // The session menu's switch, the way the desktop sends it.
    tmuxy_core::host::run_with_output(&monitor.tx, "switch-client -t '=away'", "home", None)
        .await
        .expect("the switch runs");
    common::wait_until("the client on away", Duration::from_secs(10), || {
        let on = server.tmux(&["list-clients", "-F", "#{client_session}"]) == "away";
        async move { on }
    })
    .await;
    // Another session made elsewhere: not this client's change.
    server.tmux(&["new-session", "-d", "-s", "elsewhere"]);

    let start = current("away");
    let picked = server
        .tmux(&["list-windows", "-t", "=away:", "-F", "#{window_id}"])
        .lines()
        .find(|id| *id != start)
        .expect("a second tab")
        .to_string();
    tmuxy_core::host::run_with_output(
        &monitor.tx,
        &format!("select-window -t {picked}"),
        "home",
        None,
    )
    .await
    .expect("the select runs in the session switched to");
    common::wait_until("away on the picked tab", Duration::from_secs(10), || {
        let done = current("away") == picked;
        async move { done }
    })
    .await;
    assert!(monitor.errors().is_empty(), "{:?}", monitor.errors());
}
