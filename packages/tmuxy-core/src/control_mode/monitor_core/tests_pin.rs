//! A window selected by id is pinned to this client's session (X13), as
//! tmux last told this client it is; and the window another session selects
//! is not this one's (M9).

use super::tests::{core, with_a_pane, Core};
use super::*;

/// X13. A window selected by id is selected in this client's session, by
/// the name tmux gave until it gave the id, by the id after, which a rename
/// leaves and the client's own switch moves: the name the monitor was made
/// for went stale on a rename, and `=app:@3` then named no session, so the
/// click failed.
#[test]
fn a_window_selected_by_id_is_pinned_to_the_clients_session_through_a_rename_and_a_switch() {
    let (mut app, now) = core("app");
    let sent = |core: &mut Core, command: &str| core.command(command, None, now).lines.join("\n");
    assert!(
        sent(&mut app, "select-window -t @3").contains("select-window -t '=app:@3'"),
        "by name before the id is known"
    );
    app.step(
        ControlModeEvent::SessionChanged {
            session_id: "$4".to_string(),
            session_name: "app".to_string(),
        },
        now,
    );
    app.step(
        ControlModeEvent::SessionRenamed {
            session_id: "$4".to_string(),
            name: "app2".to_string(),
        },
        now,
    );
    let pinned = sent(
        &mut app,
        "select-window -t @3 ; select-pane -t %5 ; splitw -h",
    );
    assert!(
        pinned.contains("select-window -t '$4:@3' ; select-pane -t %5 ; splitw -h"),
        "{pinned}"
    );
    // The client's own `switch-client`: tmux tells this client alone, and
    // the pin follows it, while the state stays on its session (M9). Pinned
    // to the session it left, a click in the one it is on named a window
    // that session does not hold, and failed.
    app.step(
        ControlModeEvent::SessionChanged {
            session_id: "$7".to_string(),
            session_name: "other".to_string(),
        },
        now,
    );
    assert!(sent(&mut app, "select-window -t @9").contains("select-window -t '$7:@9'"));
    assert_eq!(app.aggregator_mut().to_tmux_state().session_name, "app2");
    // A monitor that knows no session yet has nothing to pin to.
    let (mut fresh, now) = core("");
    assert!(fresh
        .command("select-window -t @3", None, now)
        .lines
        .join("\n")
        .contains("select-window -t @3"));
}

/// M9. tmux tells every control client of every session's current window, and
/// in a session group every member holds the same windows: the desktop's
/// second window (`app+2`) took a tab clicked in the first for its own and drew
/// it until the next re-list, half a second later, put it back.
#[test]
fn another_sessions_current_window_leaves_this_ones_tab() {
    let (mut core, now) = core("app+2");
    let changed = |session: &str, window: &str| ControlModeEvent::SessionWindowChanged {
        session_id: session.to_string(),
        window_id: window.parse().unwrap(),
    };
    let emits = |actions: &[Action<&str>]| actions.iter().any(|a| matches!(a, Action::Emit(_)));
    core.step(
        ControlModeEvent::SessionChanged {
            session_id: "$1".to_string(),
            session_name: "app+2".to_string(),
        },
        now,
    );
    with_a_pane(&mut core, now);
    core.step(
        ControlModeEvent::WindowAdd {
            window_id: "@1".parse().unwrap(),
        },
        now,
    );
    let active = |core: &mut Core| core.aggregator_mut().to_tmux_state().active_window_id;
    let at = |id: &str| Some(id.parse().unwrap());

    assert!(!emits(&core.step(changed("$0", "@1"), now)));
    assert_eq!(active(&mut core), at("@0"), "the other member's pick");
    assert!(emits(&core.step(changed("$1", "@1"), now)));
    assert_eq!(active(&mut core), at("@1"), "this member's own pick");
}
