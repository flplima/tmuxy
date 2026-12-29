//! A plugin's layout against a real tmux on a scratch socket: the fixture
//! plugin's module, installed as the user's own, keeps the pane in focus as
//! the main one through a focus change, a burst of them, a resize and a
//! closed pane. Its own binary, since the socket and the config directory
//! are process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tmuxy_core::atomic_write::write_atomic;
use tmuxy_core::control_mode::MonitorCommand;
use tmuxy_core::layout::{parse, PaneTree};

mod common;

const FIXTURE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/fixtures/plugins/e2e-layout"
);

/// The fixture plugin as `<config>/tmuxy-plugin.toml`, which needs no install.
fn install_as_the_users_own(server: &common::ScratchServer) {
    std::env::set_var("HOME", &server.home);
    std::env::set_var("XDG_CONFIG_HOME", server.home.join("config"));
    let config = tmuxy_core::paths::Layout::current().config;
    assert!(config.starts_with(&server.home), "{config:?}");
    std::fs::create_dir_all(&config).unwrap();
    let manifest = std::fs::read_to_string(format!("{FIXTURE}/tmuxy-plugin.toml")).unwrap();
    write_atomic(
        &config.join("tmuxy-plugin.toml"),
        manifest.replace("\"e2e-layout\"", "\"user\""),
    )
    .unwrap();
    let module = "main-column.wasm";
    std::fs::copy(format!("{FIXTURE}/{module}"), config.join(module)).unwrap();
}

const WITHIN: Duration = Duration::from_secs(10);

/// The window as tmux has it: the pane in focus, its size, and its layout.
struct Seen {
    active: String,
    size: String,
    layout: String,
}

fn seen(server: &common::ScratchServer) -> Seen {
    let format = "#{pane_id} #{window_width}x#{window_height} #{window_layout}";
    let line = server.tmux(&["display-message", "-p", "-t", "work", format]);
    let mut words = line.splitn(3, ' ').map(str::to_string);
    let mut next = || words.next().expect("three words");
    Seen {
        active: next(),
        size: next(),
        layout: next(),
    }
}

/// The main pane, and how many are in the column beside it.
fn main_and_column(layout: &str) -> Option<(String, usize)> {
    let PaneTree::Split {
        vertical: false,
        children,
    } = PaneTree::from(&parse(layout)?)
    else {
        return None;
    };
    match children.as_slice() {
        [PaneTree::Pane(main), PaneTree::Pane(_)] => Some((main.to_string(), 1)),
        [PaneTree::Pane(main), PaneTree::Split { children, .. }] => {
            Some((main.to_string(), children.len()))
        }
        _ => None,
    }
}

/// The window's panes as tmux lists them: the main one, then the column.
fn order(server: &common::ScratchServer) -> Vec<String> {
    let listed = server.tmux(&["list-panes", "-t", "work", "-F", "#{pane_id}"]);
    listed.lines().map(str::to_string).collect()
}

async fn main_is(server: &common::ScratchServer, what: &str, pane: &str, column: usize) {
    common::wait_until(what, WITHIN, || async {
        let now = seen(server);
        now.active == pane && main_and_column(&now.layout) == Some((pane.to_string(), column))
    })
    .await;
}

#[tokio::test]
async fn the_pane_in_focus_is_the_main_one_through_a_burst_of_focus_a_resize_and_a_close() {
    let server = common::ScratchServer::process_wide("main-column");
    install_as_the_users_own(&server);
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
    for _ in 0..3 {
        server.tmux(&["split-window", "-t", "work", "-v"]);
    }
    let monitor = server.attach("work", false).await;
    monitor
        .send(MonitorCommand::ResizeWindow {
            cols: 120,
            rows: 40,
        })
        .await;
    monitor
        .ask("set-option -w -t work @tmuxy-layout user.main-column")
        .await;
    main_is(&server, "the window laid out around the last pane", "%3", 3).await;

    monitor.ask("select-pane -t %1").await;
    main_is(&server, "the pane focused as the main one", "%1", 3).await;

    // A new pane is the main one, over the last main one and the column as
    // it was. Then it goes again.
    let was = order(&server);
    monitor.ask("split-window -h -t %1").await;
    main_is(&server, "the new pane as the main one", "%4", 4).await;
    let mut now = vec!["%4".to_string()];
    now.extend(was.iter().cloned());
    for _ in 0..5 {
        monitor.ask("display-message -p settled").await;
        assert_eq!(order(&server), now, "the column keeps its order");
    }
    monitor.ask("kill-pane -t %4").await;
    common::wait_until("the new pane gone", WITHIN, || async {
        order(&server).len() == 4
    })
    .await;
    monitor.ask("select-pane -t %1").await;
    main_is(&server, "the pane focused as the main one again", "%1", 3).await;

    // A pane split off and broken out in one line, as a new tab is made: 3.8
    // reports it in the window it has already left.
    let here = order(&server);
    for _ in 0..5 {
        monitor.ask("splitw -f ; breakp -d -n other").await;
        monitor.ask("display-message -p settled").await;
        let mut now = order(&server);
        now.sort();
        let mut want = here.clone();
        want.sort();
        assert_eq!(now, want, "the tab keeps its own panes");
        monitor.ask("kill-window -t work:other").await;
    }
    monitor.ask("select-pane -t %1").await;
    main_is(&server, "the main pane still the main one", "%1", 3).await;

    // Each is sent before tmux has answered for the one ahead of it.
    for _ in 0..5 {
        for pane in ["%0", "%2", "%3", "%0", "%2"] {
            let command = format!("select-pane -t {pane}");
            monitor.send(MonitorCommand::RunCommand { command }).await;
        }
    }
    main_is(&server, "the last pane of a burst as the main one", "%2", 3).await;
    // Nothing is still trading places: the client's own reads are answered
    // behind anything it had left to send.
    let settled = seen(&server).layout;
    for _ in 0..5 {
        monitor.ask("display-message -p settled").await;
        assert_eq!(seen(&server).layout, settled, "the panes keep moving");
    }

    monitor
        .send(MonitorCommand::ResizeWindow {
            cols: 160,
            rows: 50,
        })
        .await;
    common::wait_until("the window at its new size", WITHIN, || async {
        seen(&server).size == "160x50"
    })
    .await;
    main_is(&server, "the same main pane after a resize", "%2", 3).await;

    monitor.ask("kill-pane -t %2").await;
    common::wait_until("the pane tmux focused as the main one", WITHIN, || async {
        let now = seen(&server);
        now.active != "%2" && main_and_column(&now.layout) == Some((now.active, 2))
    })
    .await;
    assert!(monitor.errors().is_empty(), "{:?}", monitor.errors());
}
