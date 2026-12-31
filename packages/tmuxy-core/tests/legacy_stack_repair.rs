//! An older tmuxy's stack against a real tmux on a scratch socket: a tab
//! marked `@tmuxy-collapsible`, its rows folded to one line, is put back by
//! the first monitor to attach: its rows even, the option gone, every pane
//! where it was, and the person told once with two monitors attached. Its
//! own binary, since the socket is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tmuxy_core::control_mode::MonitorCommand;
use tmuxy_core::layout::{first_level_heights, parse, serialize, Node};

mod common;

const WITHIN: Duration = Duration::from_secs(10);

const NOTICE: &str = "Stacked panes are now a plugin: see tmuxy.sh/plugins";

fn layout(server: &common::ScratchServer) -> String {
    server.tmux(&["display-message", "-p", "-t", "work", "#{window_layout}"])
}

fn panes(server: &common::ScratchServer) -> Vec<String> {
    let listed = server.tmux(&["list-panes", "-t", "work", "-F", "#{pane_id}"]);
    listed.lines().map(str::to_string).collect()
}

fn marked(server: &common::ScratchServer) -> bool {
    let value = server.tmux(&["show-options", "-wqv", "-t", "work", "@tmuxy-collapsible"]);
    !value.is_empty()
}

/// The window's layout with its first-level rows `heights` tall.
fn folded(layout: &str, heights: &[u32]) -> String {
    let mut root = parse(layout).expect("a layout");
    let Node::Split {
        w, x, y, children, ..
    } = &mut root
    else {
        panic!("not rows: {layout}")
    };
    let mut cy = *y;
    for (row, h) in children.iter_mut().zip(heights) {
        row.fit(*w, *h, *x, cy);
        cy += h + 1;
    }
    serialize(&root)
}

#[tokio::test]
async fn an_old_stack_is_evened_and_unmarked_and_told_once_to_two_monitors() {
    let server = common::ScratchServer::process_wide("legacy-stack");
    server.tmux(&[
        "-f",
        "/dev/null",
        "new-session",
        "-d",
        "-s",
        "work",
        "-x",
        "120",
        "-y",
        "40",
    ]);
    server.tmux(&["set-option", "-w", "-t", "work", "window-size", "manual"]);
    // Four rows, the second two panes side by side, the last one open.
    for _ in 0..3 {
        server.tmux(&["split-window", "-t", "work", "-v"]);
    }
    server.tmux(&["split-window", "-t", "%1", "-h"]);
    server.tmux(&["select-pane", "-t", "%3"]);
    let stack = folded(&layout(&server), &[2, 1, 1, 33]);
    server.tmux(&["select-layout", "-t", "work", &stack]);
    server.tmux(&["set-option", "-w", "-t", "work", "@tmuxy-collapsible", "1"]);
    assert_eq!(
        first_level_heights(&layout(&server)),
        Some(vec![2, 1, 1, 33])
    );
    let before = panes(&server);
    let tree = parse(&layout(&server)).expect("a layout").panes();

    let (first, second) = tokio::join!(server.attach("work", false), server.attach("work", false));
    for monitor in [&first, &second] {
        monitor
            .send(MonitorCommand::ResizeWindow {
                cols: 120,
                rows: 40,
            })
            .await;
    }

    common::wait_until("the rows evened and the mark gone", WITHIN, || async {
        let heights = first_level_heights(&layout(&server)).unwrap_or_default();
        let even = heights.len() == 4
            && heights.iter().max().unwrap() - heights.iter().min().unwrap() <= 1;
        even && !marked(&server)
    })
    .await;
    assert_eq!(panes(&server), before, "every pane where it was");
    let now = parse(&layout(&server)).expect("a layout");
    assert_eq!(now.panes(), tree, "the cells in the same order");
    let Node::Split { children, .. } = &now else {
        panic!("not rows")
    };
    assert!(
        matches!(&children[1], Node::Split { vertical: false, children, .. } if children.len() == 2),
        "the row of two side by side kept: {children:?}"
    );

    let told = || [first.messages(), second.messages()].concat();
    common::wait_until("the notice", WITHIN, || async {
        told().iter().any(|m| m == NOTICE)
    })
    .await;
    for monitor in [&first, &second] {
        monitor.ask("display-message -p settled").await;
    }
    let notices = told().into_iter().filter(|m| m == NOTICE).count();
    assert_eq!(notices, 1, "{:?}", told());
    assert!(first.errors().is_empty(), "{:?}", first.errors());
    assert!(second.errors().is_empty(), "{:?}", second.errors());
}
