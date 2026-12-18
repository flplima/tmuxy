//! Pane groups in a session group, against a real tmux on a scratch socket.
//! The desktop's second window is session `<base>+2`, grouped with the base
//! session: `list-panes -a` then prints every on-screen pane twice, once per
//! session, and parked members (the stash is in no group) once. Every group
//! verb plans from that read, then runs the plan the way the `group` verb's
//! `run_all` does.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use tmuxy_core::constants::{tmux_options, STASH_SESSION};
use tmuxy_core::groups::{self, Context, Direction, Leave, Panes, Side};
use tmuxy_core::PaneId;

mod common;

/// A plan run in order, stopping at the first failure that is not
/// tolerated, which it returns.
fn run(server: &common::ScratchServer, plan: &[groups::Invocation]) -> Result<(), String> {
    for invocation in plan {
        let out = tmuxy_core::session::local_tmux_on(&server.socket)
            .args(invocation.argv())
            .output()
            .expect("tmux runs");
        if !invocation.tolerant && !out.status.success() {
            return Err(format!(
                "tmux {:?}: {}",
                invocation.argv(),
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
    }
    Ok(())
}

fn ctx() -> Context {
    Context {
        close_command: "/nonexistent/pane-group close".to_string(),
        rev_token: "t".to_string(),
    }
}

fn read(server: &common::ScratchServer) -> Panes {
    Panes::parse(&server.tmux(&["list-panes", "-a", "-F", &groups::list_panes_format()]))
}

/// Session `work` showing the member of group g0, two more members parked,
/// made the way `park` makes them, and `work+2` grouped with `work`.
fn group_of_three_in_two_windows(name: &str) -> (common::ScratchServer, PaneId) {
    let server = common::ScratchServer::with_session(name, 80, 24);
    let visible = server.tmux(&["list-panes", "-t", "=work:", "-F", "#{pane_id}"]);
    server.tmux(&[
        "new-session",
        "-d",
        "-s",
        STASH_SESSION,
        "-n",
        "stash",
        "-x",
        "80",
        "-y",
        "24",
        groups::STASH_PAYLOAD,
    ]);
    for _ in 0..2 {
        let new = server.tmux(&[
            "split-window",
            "-d",
            "-P",
            "-F",
            "#{pane_id}",
            "-t",
            &visible,
        ]);
        server.tmux(&[
            "break-pane",
            "-d",
            "-s",
            &new,
            "-t",
            &format!("{STASH_SESSION}:"),
            ";",
            "set-option",
            "-p",
            "-t",
            &new,
            tmux_options::GROUP_ID,
            "g0",
        ]);
    }
    server.tmux(&[
        "set-option",
        "-p",
        "-t",
        &visible,
        tmux_options::GROUP_ID,
        "g0",
    ]);
    server.tmux(&["new-session", "-d", "-s", "work+2", "-t", "work"]);
    (server, PaneId::parse(&visible).unwrap())
}

fn shown(server: &common::ScratchServer) -> String {
    server.tmux(&["display-message", "-p", "-t", "=work:", "#{pane_id}"])
}

#[test]
fn a_group_shown_in_two_windows_steps_leaves_and_gathers_as_in_one() {
    let (server, first) = group_of_three_in_two_windows("group-two-windows");

    // Next brings the second member on screen.
    run(
        &server,
        &groups::step(&read(&server), &first, Direction::Next),
    )
    .unwrap();
    let second = shown(&server);
    assert_ne!(second, first.as_str(), "next showed the next member");

    // The member on screen is dragged out to the tab bar: another member
    // takes its slot, and it becomes a tab of its own.
    let second = PaneId::parse(&second).unwrap();
    let plan = groups::leave(&read(&server), &second, &Leave::Tab, &ctx()).unwrap();
    run(&server, &plan).unwrap();
    let after = read(&server);
    assert_eq!(after.group_of(&second), None, "the member left its group");
    let row = after.row(&second).unwrap();
    assert!(
        !row.is_parked(),
        "it is a tab of `work`, not parked: {row:?}"
    );
    assert!(
        groups::gc(&after).is_empty(),
        "no parked member is left without a member on screen: {after:?}"
    );

    // `pane group all` gathers the panes of the tab into one group.
    let tab = server.tmux(&[
        "display-message",
        "-p",
        "-t",
        second.as_str(),
        "#{window_id}",
    ]);
    server.tmux(&["split-window", "-d", "-t", second.as_str()]);
    server.tmux(&["split-window", "-d", "-t", second.as_str()]);
    let panes = read(&server);
    let others: Vec<PaneId> = panes
        .in_window(&panes.row(&second).unwrap().window)
        .map(|r| r.pane.clone())
        .filter(|p| *p != second)
        .collect();
    assert_eq!(
        others.len(),
        2,
        "each other pane of the tab once: {others:?}"
    );
    for other in others {
        let plan = groups::join(&read(&server), &other, &second, None, &ctx()).unwrap();
        run(&server, &plan).unwrap();
    }
    let gathered = read(&server);
    let group = gathered
        .group_of(&second)
        .expect("the anchor heads a group");
    assert_eq!(gathered.members(group).len(), 3);
    assert_eq!(
        server.tmux(&["list-panes", "-t", &tab, "-F", "#{pane_id}"]),
        second.as_str(),
        "the tab shows the anchor alone"
    );
}

#[test]
fn a_leave_tmux_refuses_keeps_the_member_in_its_group() {
    let (server, first) = group_of_three_in_two_windows("group-leave-refused");
    let to = Leave::Beside {
        target: PaneId::parse("%999").unwrap(),
        side: Side::Right,
    };
    let plan = groups::leave(&read(&server), &first, &to, &ctx()).unwrap();
    assert!(
        run(&server, &plan).is_err(),
        "tmux refuses a join to no pane"
    );
    let after = read(&server);
    assert!(
        after.group_of(&first).is_some(),
        "the member keeps its tags: {after:?}"
    );
    assert!(
        groups::gc(&after).is_empty(),
        "the group still shows a member: {after:?}"
    );
}
