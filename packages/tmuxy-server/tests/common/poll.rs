//! Waiting for what a real tmux does on its own schedule: a hook, a shell
//! that has not started yet.

use std::time::{Duration, Instant};

/// Wait for `check` to hold, for at most ten seconds.
pub fn eventually(what: &str, check: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !check() {
        assert!(Instant::now() < deadline, "timed out waiting for {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}
