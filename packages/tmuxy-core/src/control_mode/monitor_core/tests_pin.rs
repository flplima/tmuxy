//! A window selected by id is pinned to this client's session (X13), as
//! tmux last told this client it is.

use super::tests::{core, Core};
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
