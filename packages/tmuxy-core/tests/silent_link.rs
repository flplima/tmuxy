//! A control-mode link that stops answering with tmux alive is replaced. A
//! `wait-for` run on the control client holds that client's command queue
//! behind an unsignalled channel, so tmux answers nothing it is asked again
//! and writes it nothing, though the link never closes. The monitor counts it
//! dead once it has heard nothing for `SILENT_LINK_LIMIT` while replies time
//! out, ends it as a lost link, and the supervisor attaches a fresh client,
//! which answers. Against a real tmux on a scratch socket; its own binary,
//! since the socket is process-wide.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tmuxy_core::control_mode::{MonitorCommand, MonitorConfig};
use tmuxy_core::host::{
    self, Attempt, Ended, GaveUp, Host, HostEvent, RuntimeConfig, SessionRuntime, Sink, Task,
};
use tmuxy_core::TmuxError;

mod common;

struct Nowhere;

impl Sink for Nowhere {
    fn emit(&self, _event: HostEvent) {}

    fn appearance(&self, _settings: &tmuxy_core::theme::ThemeSettings) {}
}

/// Attaches to `work` until the test is done, counting each link that came
/// up, and goes round again at once.
struct Counting {
    links: Arc<AtomicU32>,
    done: Arc<AtomicBool>,
}

impl Host for Counting {
    async fn before_attempt(&mut self, _ever_ran: bool) -> Attempt {
        if self.done.load(Ordering::SeqCst) {
            return Attempt::Stop;
        }
        Attempt::Connect(MonitorConfig {
            session: "work".to_string(),
            ..MonitorConfig::default()
        })
    }

    async fn create_session(&mut self, _config: &mut MonitorConfig) {}

    async fn connected(&mut self) -> bool {
        self.links.fetch_add(1, Ordering::SeqCst);
        true
    }

    async fn ended(&mut self) -> Ended {
        Ended::Judge
    }

    async fn connect_failed(&mut self, _error: &TmuxError, _ever_ran: bool) -> bool {
        false
    }

    async fn gave_up(&mut self, _message: String) -> GaveUp {
        GaveUp::Stop
    }

    async fn spawn(&self, task: Task) {
        tokio::spawn(task);
    }

    async fn sleep(&self, _duration: Duration) {}
}

#[tokio::test]
async fn a_link_that_stops_answering_is_replaced_by_a_fresh_one() {
    let server = common::ScratchServer::process_wide("silent-link");
    std::env::set_var("TMUXY_NO_SNAPSHOT", "1");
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
    let runtime = SessionRuntime::new(
        RuntimeConfig {
            session: "work".to_string(),
            preview: Arc::default(),
            preview_scope: "work".to_string(),
            restore: false,
        },
        Arc::new(Nowhere),
    );
    let links = Arc::new(AtomicU32::new(0));
    let done = Arc::new(AtomicBool::new(false));
    let host = Counting {
        links: Arc::clone(&links),
        done: Arc::clone(&done),
    };
    let supervisor = tokio::spawn(host::supervise(host, Arc::clone(&runtime)));

    let first = runtime.channel().await.expect("the first link comes up");
    let hold_channel = format!("silent_link_hold_{}", std::process::id());
    first
        .send(MonitorCommand::RunCommand {
            command: format!("wait-for {hold_channel}"),
        })
        .await
        .expect("the first link takes the command");

    // A page keeps asking, as the app does. Each question waits out its
    // timeout on the held link, until a fresh link answers.
    let deadline = std::time::Instant::now() + Duration::from_secs(60);
    let mut unanswered = 0;
    loop {
        let tx = runtime.channel().await.expect("a link comes up");
        match host::run_with_output(&tx, "display -p ok", None).await {
            Ok(answer) => {
                assert_eq!(answer.trim(), "ok");
                break;
            }
            Err(_) => unanswered += 1,
        }
        assert!(
            std::time::Instant::now() < deadline,
            "no fresh link answered"
        );
    }
    assert!(unanswered > 0, "wait-for held nothing up");
    assert_eq!(links.load(Ordering::SeqCst), 2);

    done.store(true, Ordering::SeqCst);
    runtime.shut_down_connection().await;
    supervisor.await.unwrap();
}
