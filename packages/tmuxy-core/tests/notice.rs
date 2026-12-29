//! What a process outside the monitor tells the person reaches a control
//! client once, on every supported tmux: as `%message` from 3.4 on, through
//! the notice subscription before it.
//!
//! Needs a `tmux` binary (`TMUX_BIN` names another).

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::io::{BufRead as _, Write as _};
use std::time::{Duration, Instant};

use tmuxy_core::constants::tmux_formats::{subscribe_notice_command, NOTICE_SUBSCRIPTION_NAME};
use tmuxy_core::constants::tmux_options::NOTICE;
use tmuxy_core::control_mode::{ControlModeEvent, Notice, Parser, SideEffect, StateAggregator};

#[test]
fn a_notice_reaches_a_control_client_once_and_an_old_one_never() {
    let server = common::ScratchServer::process_wide("notice");
    server.tmux(&["-f", "/dev/null", "new-session", "-d", "-s", "work"]);
    server.tmux(&["set-environment", "-g", "-u", "TMUX_SOCKET"]);
    server.tmux(&["set-option", "-t", "work", NOTICE, "t0:said before"]);
    let pane = server.tmux(&["display-message", "-p", "-t", "work", "#{pane_id}"]);
    let dirs = tmuxy_core::paths::Layout {
        config: server.home.join("config"),
        data: server.home.join("data"),
        state: server.home.join("state"),
        home: server.home.clone(),
    };

    let mut client = tmuxy_core::session::local_tmux_on(&server.socket)
        .args(["-C", "attach", "-t", "work"])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    let stdout = client.stdout.take().unwrap();
    std::thread::spawn(move || {
        for line in std::io::BufReader::new(stdout).lines() {
            if tx.send(line.unwrap()).is_err() {
                break;
            }
        }
    });
    let input = client.stdin.as_mut().unwrap();
    writeln!(input, "{}", subscribe_notice_command()).unwrap();

    let mut parser = Parser::new();
    let mut aggregator = StateAggregator::new();
    let mut messages: Vec<String> = Vec::new();
    // Reads what tmux sends until `done` (told of every event and of what has
    // been shown), which must come within ten seconds.
    let mut read_until = |done: &mut dyn FnMut(Option<&ControlModeEvent>, &[String]) -> bool| {
        let started = Instant::now();
        loop {
            assert!(started.elapsed() < Duration::from_secs(10), "{messages:?}");
            let event = rx
                .recv_timeout(Duration::from_millis(100))
                .ok()
                .and_then(|line| parser.parse_line(&line));
            if let Some(event) = event.clone() {
                for effect in aggregator.step(event).effects {
                    if let SideEffect::Notify(Notice::Message(text)) = effect {
                        messages.push(text);
                    }
                }
            }
            if done(event.as_ref(), &messages) {
                return messages.clone();
            }
        }
    };

    // The subscription's starting value: what was said before.
    let before = read_until(&mut |event, _| {
        matches!(event, Some(ControlModeEvent::SessionSubscriptionChanged { name, .. })
            if name == NOTICE_SUBSCRIPTION_NAME)
    });
    assert!(before.is_empty(), "{before:?}");

    // The same text twice is two messages; a `#`, a `%`
    // or a quote is only text.
    let text = "plugin x: it's #{pane_id} at 100% #(id) %d %H %%";
    for count in 1..=2 {
        tmuxy_core::notice::show(&dirs, &pane, text);
        // tmux looks at a subscription once a second: a second copy, come the
        // other way, is here within two and a half.
        let mut seen: Option<Instant> = None;
        let shown = read_until(&mut |_, shown| {
            if shown.len() >= count {
                seen.get_or_insert_with(Instant::now);
            }
            seen.is_some_and(|at| at.elapsed() > Duration::from_millis(2500))
        });
        assert_eq!(shown, vec![text; count]);
    }
    let _ = writeln!(client.stdin.as_mut().unwrap(), "detach");
    let _ = client.wait();
}
