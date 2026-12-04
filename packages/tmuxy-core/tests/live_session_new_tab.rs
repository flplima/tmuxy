//! A new tab opens in the client's session as it is now, against a real tmux
//! on a scratch socket: after a `tmux rename-session` to a name the old one
//! is no prefix of, and after the client's own `switch-client` (the desktop's
//! session menu). The router's `new-window` rewrite named the session the
//! host attached with: after the rename `splitw -t 'ren'` failed with "can't
//! find pane", after the switch the tab opened in the session left behind.
//! Its own binary, since the socket is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

mod common;

#[tokio::test]
async fn a_new_tab_opens_in_the_clients_session_after_a_rename_and_a_switch() {
    let server = common::ScratchServer::process_wide("live-new-tab");
    for session in ["ren", "away"] {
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
    }
    let monitor = server.attach("ren", false).await;
    monitor.state().await;
    let tabs = |session: &str| {
        server
            .tmux(&[
                "list-windows",
                "-t",
                &format!("={session}:"),
                "-F",
                "#{window_id}",
            ])
            .lines()
            .count()
    };
    // What the `+` button sends, by the router path every client mutation
    // takes.
    let new_tab = || tmuxy_core::host::run_with_output(&monitor.tx, "new-window", None);

    // A name nothing else starts with: tmux would take a stale `ren` as a
    // prefix of `ren2` and hide the bug.
    server.tmux(&["rename-session", "-t", "=ren", "other"]);
    new_tab().await.expect("a new tab after the rename");
    common::wait_until("a second tab in other", Duration::from_secs(10), || {
        let done = tabs("other") == 2;
        async move { done }
    })
    .await;

    // The session menu's switch, the way the desktop sends it.
    tmuxy_core::host::run_with_output(&monitor.tx, "switch-client -t '=away'", None)
        .await
        .expect("the switch runs");
    common::wait_until("the client on away", Duration::from_secs(10), || {
        let on = server.tmux(&["list-clients", "-F", "#{client_session}"]) == "away";
        async move { on }
    })
    .await;
    new_tab().await.expect("a new tab after the switch");
    common::wait_until("a second tab in away", Duration::from_secs(10), || {
        let done = tabs("away") == 2;
        async move { done }
    })
    .await;
    assert_eq!(tabs("other"), 2, "the session left behind got no tab");
    assert!(monitor.errors().is_empty(), "{:?}", monitor.errors());
}
