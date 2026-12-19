//! A chrome window never stays the session's current window (M17), against a
//! real tmux on a scratch socket. tmux numbers a float's window among the
//! tabs, so a `next-window` typed in a pane's shell (here, a second, plain
//! client) steps onto it, and the tab went blank until it was clicked. The
//! monitor selects the tab again. Its own binary, since the socket is
//! process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

mod common;

#[tokio::test]
async fn next_window_onto_a_float_leaves_the_tab_current() {
    let server = common::ScratchServer::process_wide("chrome-current");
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
    let current = || server.tmux(&["display-message", "-p", "-t", "=work:", "#{window_id}"]);
    let tab = current();
    // A float as tmuxy makes one: a window of its own, never made current,
    // tagged with what it is and the tab it is drawn over.
    let float = server.tmux(&[
        "new-window",
        "-d",
        "-P",
        "-F",
        "#{window_id}",
        "-t",
        "=work:",
    ]);
    server.tmux(&[
        "set-option",
        "-w",
        "-t",
        &float,
        "@tmuxy-window-type",
        "float",
    ]);
    server.tmux(&[
        "set-option",
        "-w",
        "-t",
        &float,
        "@tmuxy-float-parent",
        &tab,
    ]);
    let monitor = server.attach("work", false).await;
    monitor.state().await;

    server.tmux(&["next-window", "-t", "=work:"]);

    common::wait_until("the tab current again", Duration::from_secs(10), || {
        let done = current() == tab;
        async move { done }
    })
    .await;
    let (monitor, tab) = (&monitor, tab.as_str());
    common::wait_until(
        "the monitor's state on the tab",
        Duration::from_secs(10),
        move || async move {
            let active = monitor.state().await.active_window_id;
            active.is_some_and(|id| id == tab)
        },
    )
    .await;
    assert!(monitor.errors().is_empty(), "{:?}", monitor.errors());
}
