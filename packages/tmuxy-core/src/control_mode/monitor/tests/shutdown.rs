//! What a deliberate shutdown sends before it detaches (M19).

use super::*;

/// A monitor on session `$1` (group `pair`) that set window `@3` up, shut
/// down with `clients` as tmux's answer to who is attached: what it sent.
async fn shut_down_with(clients: &str) -> Vec<String> {
    let log: Log = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let (_tx, rx) = mpsc::channel(1);
    let link = Scripted {
        events: Default::default(),
        sent: std::sync::Arc::clone(&log),
    };
    let mut monitor = TmuxMonitor::over(link, MonitorConfig::default(), rx);
    let markers = monitor.core.aggregator().markers().clone();
    monitor.connection.events.extend([
        ControlModeEvent::SessionChanged {
            session_id: "$1".to_string(),
            session_name: "work".to_string(),
        },
        ControlModeEvent::WindowAdd {
            window_id: "@3".parse().unwrap(),
        },
    ]);
    let emitter = Recording(std::sync::Arc::clone(&log));
    let mut rs = RunState::new(&monitor.config, Instant::now());
    for _ in 0..2 {
        assert!(step(&mut monitor, &emitter, &mut rs).await);
    }
    // Reply ids are handed out in order: the shutdown's query takes the next.
    let probe = monitor.core.command("list-sessions", None, Instant::now());
    let id = (probe.reply_id().expect("wrapped") + 1).to_string();
    monitor.connection.events.extend([
        marked(&markers, REPLY_BEGIN_MARKER, &id),
        response(clients),
        marked(&markers, REPLY_END_MARKER, &id),
    ]);
    log.lock().unwrap().clear();
    let running = monitor
        .on_command(&emitter, &mut rs, Some(MonitorCommand::Shutdown))
        .await;
    assert!(!running, "a shutdown ends the loop");
    let sent = log.lock().unwrap().clone();
    sent
}

const RELEASE_3: &str =
    "set-option -wu -t @3 window-size ; set-option -wu -t @3 aggressive-resize ; \
set-option -wu -t @3 allow-rename ; set-option -wqu -t @3 allow-passthrough";

/// M19: the last tmuxy to let go of a session gives its windows back to
/// tmux, after asking who else is attached and before it detaches; a plain
/// client, or a control client on an unrelated session, does not stop it.
/// Another control client on the session or its group does: a release would
/// let tmux size the windows under that tmuxy.
#[tokio::test]
async fn a_shutdown_gives_the_windows_back_before_the_detach_unless_another_tmuxy_shows_them() {
    let at = |log: &[String], wanted: &str| log.iter().position(|c| c == wanted);
    for alone in ["1 $1 pair", "1 $1 pair\n0 $1 pair\n1 $7 \n0 $2 pair"] {
        let log = shut_down_with(alone).await;
        let asked = log
            .iter()
            .position(|c| c.starts_with("list-clients -F"))
            .unwrap_or_else(|| panic!("never asked who is attached: {log:?}"));
        let released = at(&log, RELEASE_3)
            .unwrap_or_else(|| panic!("{alone:?}: the window was not given back: {log:?}"));
        let closed = at(&log, "<close>").expect("detached");
        assert!(asked < released && released < closed, "{log:?}");
    }
    for shared in [
        "1 $1 pair\n1 $1 pair",
        "1 $1 pair\n1 $2 pair",
        "1 $9 \n0 $1 ",
    ] {
        let log = shut_down_with(shared).await;
        assert!(
            !log.iter().any(|c| c.contains("set-option -wu")),
            "{shared:?}: released under another tmuxy, or without seeing itself: {log:?}"
        );
        assert!(
            at(&log, "<close>").is_some(),
            "{shared:?}: not detached: {log:?}"
        );
    }
}
