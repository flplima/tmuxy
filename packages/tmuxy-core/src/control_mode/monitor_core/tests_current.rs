//! A chrome window never stays the session's current window (M17): tmux
//! numbers floats, sidebars and hidden windows among the tabs, so a
//! `next-window` typed in a pane, a `select-window -t :=2` or a script can
//! make one current, and the tab went blank, or the sidebar's tree was drawn
//! across it with the keys going to it.

use super::tests::{core, marked, response, sent, Core};
use super::*;
use crate::constants::tmux_formats::{RowBuilder, TmuxList, WindowColumn};
use crate::control_mode::state::{LIST_BEGIN_MARKER, LIST_END_MARKER};

/// A core whose client tmux has put on session `$0`.
fn on_session() -> (Core, Instant) {
    let (mut core, now) = core("app");
    core.step(
        ControlModeEvent::SessionChanged {
            session_id: "$0".to_string(),
            session_name: "app".to_string(),
        },
        now,
    );
    (core, now)
}

/// The `select-window`s among what the core sends.
fn selects(actions: &[Action<&'static str>]) -> Vec<String> {
    sent(actions)
        .into_iter()
        .filter(|line| line.starts_with("select-window"))
        .map(str::to_string)
        .collect()
}

/// A `list-windows` answer: each window is `(id, @tmuxy-window-type, float
/// parent)`, at the index of its place, `current` the session's current one.
fn list(
    core: &mut Core,
    now: Instant,
    windows: &[(&str, &str, &str)],
    current: &str,
) -> Vec<String> {
    let rows: Vec<String> = windows
        .iter()
        .zip(0u32..)
        .map(|((id, kind, parent), index)| {
            RowBuilder::<WindowColumn>::new()
                .set(WindowColumn::WindowId, id)
                .set(WindowColumn::Index, index)
                .set(WindowColumn::Active, u8::from(*id == current))
                .set(WindowColumn::WindowType, kind)
                .set(WindowColumn::FloatParent, parent)
                .set(WindowColumn::Zoomed, 0)
                .set(WindowColumn::Name, id)
                .build()
        })
        .collect();
    let mut out = Vec::new();
    for event in [
        marked(core, LIST_BEGIN_MARKER, TmuxList::Windows.name()),
        response(&rows.join("\n")),
        marked(core, LIST_END_MARKER, ""),
    ] {
        out.extend(selects(&core.step(event, now)));
    }
    out
}

/// tmux telling every control client that `session` is now on `window`.
fn changed_in(core: &mut Core, now: Instant, session: &str, window: &str) -> Vec<String> {
    let event = ControlModeEvent::SessionWindowChanged {
        session_id: session.to_string(),
        window_id: window.parse().unwrap(),
    };
    selects(&core.step(event, now))
}

fn changed(core: &mut Core, now: Instant, window: &str) -> Vec<String> {
    changed_in(core, now, "$0", window)
}

const TAB_AND_FLOAT: [(&str, &str, &str); 2] = [("@0", "", ""), ("@1", "float", "@0")];

/// M17. `next-window` from the one tab steps onto the float's window: the
/// tab is selected again, in this client's session (X13).
#[test]
fn a_float_made_current_gives_the_session_its_tab_back() {
    let (mut core, now) = on_session();
    assert!(
        list(&mut core, now, &TAB_AND_FLOAT, "@0").is_empty(),
        "a tab current is left alone"
    );
    assert_eq!(changed(&mut core, now, "@1"), ["select-window -t '$0:@0'"]);
}

/// M17. The tab picked: the one a float is drawn over, else the tab current
/// before, else the first tab by index.
#[test]
fn the_tab_picked_is_the_floats_own_then_the_one_before_then_the_first() {
    let (mut core, now) = on_session();
    let windows = [
        ("@0", "", ""),
        ("@1", "float", "@2"),
        ("@2", "", ""),
        ("@3", "sidebar-left", ""),
        ("@4", "float", "@9"),
        ("@5", "hidden", ""),
    ];
    list(&mut core, now, &windows, "@0");
    assert_eq!(
        changed(&mut core, now, "@1"),
        ["select-window -t '$0:@2'"],
        "the tab the float is drawn over"
    );
    changed(&mut core, now, "@2");
    assert_eq!(
        changed(&mut core, now, "@3"),
        ["select-window -t '$0:@2'"],
        "a sidebar: the tab before"
    );
    changed(&mut core, now, "@2");
    assert_eq!(
        changed(&mut core, now, "@4"),
        ["select-window -t '$0:@2'"],
        "a float whose tab is gone: the tab before"
    );
    changed(&mut core, now, "@2");
    assert_eq!(
        changed(&mut core, now, "@5"),
        ["select-window -t '$0:@2'"],
        "a hidden window: the tab before"
    );

    // Attached while a hidden window was current: no tab before it, so the
    // first by index, which is not the lowest id.
    let (mut fresh, now) = on_session();
    let windows = [("@8", "hidden", ""), ("@6", "", ""), ("@2", "", "")];
    assert_eq!(
        list(&mut fresh, now, &windows, "@8"),
        ["select-window -t '$0:@6'"]
    );
}

/// M17. A session whose windows are all chrome windows has no tab to go
/// back to: it is left on the one tmux picked.
#[test]
fn a_session_of_chrome_windows_alone_stays_on_its_current_one() {
    let (mut core, now) = on_session();
    let windows = [("@0", "float", ""), ("@1", "sidebar-right", "")];
    assert!(list(&mut core, now, &windows, "@0").is_empty());
    assert!(changed(&mut core, now, "@1").is_empty());
}

/// M17. One correction each time a chrome window is made current: a re-list
/// sent before the correction ran still reports the float, and asks nothing
/// more; the next step onto it, after a tab was current, asks again.
#[test]
fn a_float_made_current_is_corrected_once_each_time() {
    let (mut core, now) = on_session();
    list(&mut core, now, &TAB_AND_FLOAT, "@0");
    assert_eq!(changed(&mut core, now, "@1").len(), 1);
    assert!(
        list(&mut core, now, &TAB_AND_FLOAT, "@1").is_empty(),
        "a stale list"
    );
    assert!(
        changed(&mut core, now, "@0").is_empty(),
        "the correction landed"
    );
    assert!(list(&mut core, now, &TAB_AND_FLOAT, "@0").is_empty());
    assert_eq!(changed(&mut core, now, "@1").len(), 1, "stepped onto again");
}

/// M17, M9. Only this session's own change, known for what it is, is
/// corrected: another group member's current window is that member's (its
/// own monitor corrects it), a change before tmux names this client's
/// session could be another member's, and a window only announced is not
/// known to be a chrome window until list-windows says so.
#[test]
fn a_change_not_known_to_be_this_sessions_chrome_window_moves_nothing() {
    let (mut core, now) = on_session();
    list(&mut core, now, &TAB_AND_FLOAT, "@0");
    assert!(
        changed_in(&mut core, now, "$1", "@1").is_empty(),
        "another member's"
    );

    let (mut early, now) = super::tests::core("app");
    assert!(
        list(&mut early, now, &TAB_AND_FLOAT, "@1").is_empty(),
        "no session id"
    );

    let (mut core, now) = on_session();
    list(&mut core, now, &TAB_AND_FLOAT, "@0");
    core.step(
        ControlModeEvent::WindowAdd {
            window_id: "@5".parse().unwrap(),
        },
        now,
    );
    assert!(changed(&mut core, now, "@5").is_empty(), "only announced");
    let windows = [("@0", "", ""), ("@1", "float", "@0"), ("@5", "", "")];
    assert!(
        list(&mut core, now, &windows, "@5").is_empty(),
        "listed: a tab"
    );
}

/// M17. The client pins a binding to where the user is. With the keyboard in
/// a float, the pin is the float's pane alone (`keyboard.ts`, `bindingPin`):
/// tmux's current window stays the tab, and nothing is corrected. A pin that
/// names the float's window makes it current: the list has run whole in the
/// float's pane by the time tmux announces it, the tab is selected once
/// after, and the tab current again asks nothing more.
#[test]
fn a_command_pinned_to_a_floats_pane_runs_there_and_the_tab_comes_back_once() {
    let (mut core, now) = on_session();
    list(&mut core, now, &TAB_AND_FLOAT, "@0");
    let overlay = core.command("select-pane -t %5 ; send-keys -X cancel", None, now);
    assert!(!overlay.lines.join("\n").contains("select-window"));
    let focus = core.step(
        ControlModeEvent::WindowPaneChanged {
            window_id: "@1".parse().unwrap(),
            pane_id: "%5".parse().unwrap(),
        },
        now,
    );
    assert!(selects(&focus).is_empty());

    let pinned = core.command(
        "select-window -t @1 ; select-pane -t %5 ; copy-mode",
        None,
        now,
    );
    let pinned = pinned.lines.join("\n");
    assert!(
        pinned.contains("select-window -t '$0:@1' ; select-pane -t %5 ; copy-mode"),
        "{pinned}"
    );
    assert_eq!(changed(&mut core, now, "@1"), ["select-window -t '$0:@0'"]);
    assert!(changed(&mut core, now, "@0").is_empty());
}

/// M17. Promoting a float into a tab (`set-option -u -w -t @1 @tmuxy-window-type`
/// followed by `select-window -t @1`) emits `%session-window-changed` before
/// the trailing `list-windows` lands: the guard must not bounce focus back to
/// the parent tab, while a failed unset is still corrected once `list-windows`
/// reports the window as a float again.
#[test]
fn a_float_promoted_to_a_tab_stays_current() {
    let (mut core, now) = on_session();
    list(&mut core, now, &TAB_AND_FLOAT, "@0");

    let promote = core.command(
        "set-option -u -w -t @1 @tmuxy-window-type ; set-option -u -w -t @1 @tmuxy-float-parent ; select-window -t @1",
        None,
        now,
    );
    assert!(!promote.relists.is_empty(), "unset still re-lists windows");
    assert!(
        changed(&mut core, now, "@1").is_empty(),
        "promoted float stays current before list-windows arrives"
    );
    let promoted = [("@0", "", ""), ("@1", "", "")];
    assert!(list(&mut core, now, &promoted, "@1").is_empty());

    // If tmux rejected the unset, the authoritative list restores M17.
    let (mut failed, now) = on_session();
    list(&mut failed, now, &TAB_AND_FLOAT, "@0");
    failed.command(
        "set-option -u -w -t @1 @tmuxy-window-type ; select-window -t @1",
        None,
        now,
    );
    assert!(changed(&mut failed, now, "@1").is_empty());
    assert_eq!(
        list(&mut failed, now, &TAB_AND_FLOAT, "@1"),
        ["select-window -t '$0:@0'"]
    );
}
