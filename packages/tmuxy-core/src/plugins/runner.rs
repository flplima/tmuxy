//! Running a plugin's command to its end, under a deadline, with its output
//! kept up to a cap: what a page's method (`methods`) and a file type's
//! opener (`openers`) share.
//!
//! The command runs in its own process group, which is killed past the
//! deadline, so what it started does not outlive the call.

use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use super::guards::kill_group;

/// The most of the answer kept; the rest is dropped and the call says so.
pub const MAX_STDOUT_BYTES: usize = 1024 * 1024;
/// The most of stderr kept.
pub const MAX_STDERR_BYTES: usize = 64 * 1024;
/// How long output is waited for once the command has exited: a grandchild
/// holding the pipe open must not hold the call.
const OUTPUT_GRACE: Duration = Duration::from_millis(500);

/// A finished call: how the command ended, and what it printed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ran {
    /// Its exit status (128 and the signal for one killed by a signal).
    pub status: i32,
    pub stdout: String,
    /// The answer was longer than [`MAX_STDOUT_BYTES`].
    pub stdout_cut: bool,
    pub stderr: String,
}

/// Output kept up to a cap, the rest counted and dropped.
#[derive(Default)]
struct Capture {
    kept: Vec<u8>,
    cut: bool,
}

/// Read `source` to its end on a thread of its own, keeping `cap` bytes.
/// Returns what is kept so far, and a signal for the end.
fn capture(
    mut source: impl Read + Send + 'static,
    cap: usize,
) -> (Arc<Mutex<Capture>>, mpsc::Receiver<()>) {
    let shared = Arc::new(Mutex::new(Capture::default()));
    let (done, ended) = mpsc::channel();
    let into = Arc::clone(&shared);
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        while let Ok(n) = source.read(&mut chunk) {
            if n == 0 {
                break;
            }
            let Ok(mut kept) = into.lock() else { break };
            let room = cap.saturating_sub(kept.kept.len());
            kept.kept.extend_from_slice(&chunk[..n.min(room)]);
            kept.cut |= n > room;
        }
        let _ = done.send(());
    });
    (shared, ended)
}

fn text_of(shared: &Mutex<Capture>) -> (String, bool) {
    let kept = shared
        .lock()
        .map(|c| (c.kept.clone(), c.cut))
        .unwrap_or_default();
    (String::from_utf8_lossy(&kept.0).into_owned(), kept.1)
}

/// What a capture holds once its pipe has ended, or after a short grace.
fn settled(capture: Option<(Arc<Mutex<Capture>>, mpsc::Receiver<()>)>) -> (String, bool) {
    let Some((shared, ended)) = capture else {
        return (String::new(), false);
    };
    let _ = ended.recv_timeout(OUTPUT_GRACE);
    text_of(&shared)
}

pub fn exit_status(status: std::process::ExitStatus) -> i32 {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(signal) = status.signal() {
            return 128 + signal;
        }
    }
    status.code().unwrap_or(1)
}

/// Run `cmd` (its arguments, environment and directory set) to its end.
/// `stdin` is written to it, or it gets none. `Err` is why it did not run to
/// its end: it did not start, or the deadline came first and the process
/// group was killed.
pub fn run(
    mut cmd: Command,
    stdin: Option<&str>,
    deadline: Instant,
    timeout: Duration,
) -> Result<Ran, String> {
    cmd.stdin(if stdin.is_some() {
        Stdio::piped()
    } else {
        Stdio::null()
    })
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    let program = cmd.get_program().to_string_lossy().into_owned();
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("{program:?} did not start: {e}"))?;
    if let (Some(mut pipe), Some(text)) = (child.stdin.take(), stdin) {
        let line = format!("{text}\n");
        // Its own thread: a command that never reads must not hold the call.
        std::thread::spawn(move || {
            let _ = pipe.write_all(line.as_bytes());
        });
    }
    let out = child.stdout.take().map(|p| capture(p, MAX_STDOUT_BYTES));
    let err = child.stderr.take().map(|p| capture(p, MAX_STDERR_BYTES));
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(10)),
            Ok(None) => {
                kill_group(&mut child);
                return Err(format!("timed out after {}s", timeout.as_secs_f32()));
            }
            Err(e) => {
                kill_group(&mut child);
                return Err(e.to_string());
            }
        }
    };
    let (stdout, stdout_cut) = settled(out);
    let (stderr, _) = settled(err);
    Ok(Ran {
        status: exit_status(status),
        stdout,
        stdout_cut,
        stderr,
    })
}
