//! A tab picked after the session was renamed is selected, against a real
//! tmux on a scratch socket. The window is pinned to the client's session
//! (X13); pinned by the name the host attached with, `=old:@N` named no
//! session once the user ran `tmux rename-session`, and the click failed
//! with "can't find session". Its own binary, since the socket is
//! process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

mod common;

#[tokio::test]
async fn a_tab_picked_after_a_rename_is_selected() {
    let server = common::ScratchServer::process_wide("renamed-select");
    server.tmux(&[
        "-f",
        "/dev/null",
        "new-session",
        "-d",
        "-s",
        "ren",
        "-x",
        "80",
        "-y",
        "24",
    ]);
    server.tmux(&["new-window", "-d", "-t", "ren:"]);
    let monitor = server.attach("ren", false).await;
    // The baseline: the monitor has heard which session it is on.
    monitor.state().await;

    // A name nothing else starts with: tmux would take a stale `ren` as a
    // prefix of `ren2` and hide the bug.
    server.tmux(&["rename-session", "-t", "=ren", "other"]);
    let current = || server.tmux(&["display-message", "-p", "-t", "=other:", "#{window_id}"]);
    let start = current();
    let picked = server
        .tmux(&["list-windows", "-t", "=other:", "-F", "#{window_id}"])
        .lines()
        .find(|id| *id != start)
        .expect("a second tab")
        .to_string();

    // What a tab click sends, by the router path every client mutation takes,
    // with the name the host attached with: `ren`, stale now.
    tmuxy_core::host::run_with_output(
        &monitor.tx,
        &format!("select-window -t {picked}"),
        "ren",
        None,
    )
    .await
    .expect("the select runs in the renamed session");

    common::wait_until("the picked tab selected", Duration::from_secs(10), || {
        let done = current() == picked;
        async move { done }
    })
    .await;
    assert!(monitor.errors().is_empty(), "{:?}", monitor.errors());
}
