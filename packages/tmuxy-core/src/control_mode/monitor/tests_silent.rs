//! A link that stops answering though it never closed is ended as a lost one
//! is, so the host's supervisor connects afresh; a link that answers slowly
//! but steadily is kept.

use super::*;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// A link whose reads the test sets, that delivers no event, and whose close
/// never finishes: a tmux that reads nothing holds the detach line.
struct Quiet {
    reads: Arc<Mutex<LinkReads>>,
    closed: Arc<AtomicBool>,
}

impl ControlLink for Quiet {
    async fn send_commands<S: AsRef<str> + Sync>(
        &mut self,
        _commands: &[S],
    ) -> Result<(), TmuxError> {
        Ok(())
    }
    async fn recv(&mut self) -> Option<ControlModeEvent> {
        std::future::pending().await
    }
    async fn graceful_close(&mut self) {
        self.closed.store(true, Ordering::SeqCst);
        std::future::pending::<()>().await;
    }
    fn reads(&self) -> Option<LinkReads> {
        Some(*self.reads.lock().unwrap())
    }
}

struct Unwatched;
impl super::super::log::LogSink for Unwatched {}
impl StateEmitter for Unwatched {
    fn emit_state(&self, _update: StateUpdate) {}
    fn emit_error(&self, error: String) {
        panic!("unexpected error: {error}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_link_that_stops_answering_ends_and_a_slow_steady_one_does_not() {
    let start = Instant::now();
    let at = |secs: u64| start + Duration::from_secs(secs);
    let reads = Arc::new(Mutex::new(LinkReads {
        lines: 10,
        last_at: Some(start),
    }));
    let closed = Arc::new(AtomicBool::new(false));
    let link = Quiet {
        reads: Arc::clone(&reads),
        closed: Arc::clone(&closed),
    };
    let (_tx, rx) = mpsc::channel(1);
    let mut monitor = TmuxMonitor::over(link, MonitorConfig::default(), rx);
    let mut rs = RunState::new(&monitor.config, start);
    let ask = |monitor: &mut TmuxMonitor<Quiet>, secs: u64| {
        let read = monitor.connection.reads().expect("the link counts");
        monitor.core.link_read(read);
        let (reply, _) = oneshot::channel();
        monitor.core.command("display -p hi", Some(reply), at(secs));
    };

    // Every reply runs past its timeout, and tmux's lines keep coming.
    for secs in (0..60).step_by(5) {
        ask(&mut monitor, secs);
        *reads.lock().unwrap() = LinkReads {
            lines: 11 + secs,
            last_at: Some(at(secs + 4)),
        };
        assert!(
            monitor.on_tick(&Unwatched, &mut rs, at(secs + 5)).await,
            "a slow but steady link was ended at {secs} s"
        );
    }

    // Then nothing at all, from 59 s on.
    ask(&mut monitor, 70);
    assert!(monitor.on_tick(&Unwatched, &mut rs, at(75)).await);
    ask(&mut monitor, 80);
    assert!(
        !monitor.on_tick(&Unwatched, &mut rs, at(85)).await,
        "a link silent for 26 s with its replies timing out was kept"
    );
    assert!(
        closed.load(Ordering::SeqCst),
        "the silent link was not closed"
    );
}
