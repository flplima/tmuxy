//! The question put to another pane's user is `tmuxy_core::ask`, the protocol
//! the MCP endpoint speaks too. The answer keeps the CLI's contract
//! (`packages/tmuxy-cli/README.md`): exit 0 sent · 1 declined, unanswered or
//! failed · 2 bad command line · 3 the pane is gone, and under `--json` one
//! object on stdout.

use std::time::Duration;

use tmuxy_core::ask::{self, Deadline, Question, Refused, SendRules};
use tmuxy_core::permissions::{self, Decision};
use tmuxy_core::{CommandError, PaneId};

use crate::cli_json::{self, Answer, EXIT_FAILED, EXIT_SENT, EXIT_TARGET, EXIT_USAGE};

#[derive(clap::Args, Debug)]
pub struct SendArgs {
    /// The pane to type into (a pane id).
    #[arg(long)]
    target: String,
    /// The caller's own pane, when it really runs in one: a send into it asks
    /// nothing, and its program names the caller.
    #[arg(long)]
    caller_pane: Option<String>,
    /// The caller's process name, for a caller in no pane.
    #[arg(long)]
    caller_process: Option<String>,
    /// Give up on an unanswered question after this many seconds.
    #[arg(long, value_parser = clap::value_parser!(u64).range(1..))]
    timeout: Option<u64>,
    /// Paste the keys, joined by spaces, as one text instead of typing them.
    #[arg(long)]
    paste: bool,
    /// Answer in JSON.
    #[arg(long)]
    json: bool,
    /// After sending, wait for the agent in the pane to start working and
    /// finish (`send_cli/wait.rs`).
    #[arg(long)]
    wait: bool,
    /// With --wait: seconds the agent has to start working before the send
    /// is reported stalled.
    #[arg(long, default_value_t = 5, value_parser = clap::value_parser!(u64).range(1..))]
    stall_after: u64,
    /// With --wait: how long it may work (`30s`, `10m`, `2h`).
    #[arg(long, default_value = "30m")]
    wait_for: String,
    /// Wait in line while the pane is busy (working, or at a prompt), then
    /// send (`send_cli/queued.rs`).
    #[arg(long)]
    queue: bool,
    /// Post the text to the agent's inbox socket instead of typing it: a
    /// spike, off unless `@tmuxy-send-inbox` is on (docs/AGENT-INBOX.md).
    #[arg(long)]
    inbox: bool,
    /// The keys: literal text or key names (Enter, C-c, ...).
    #[arg(last = true)]
    keys: Vec<String>,
}

pub async fn run(args: SendArgs) {
    let answer = Answer::new(args.json);
    // The user's permissions file, read from disk for this send and no other.
    let file = permissions::Loaded::read(&crate::permissions_file::path());
    let code = match send(&ask::Subprocess, args, &answer, &file).await {
        Ok(()) => 0,
        // Under --json a wait that failed after the keys went in says so.
        Err((EXIT_SENT, message)) => {
            answer.fail_with(EXIT_SENT, &message, &[("sent", "true".into())])
        }
        Err((code, message)) => answer.fail(code, &message),
    };
    std::process::exit(code);
}

async fn send<T: ask::Tmux>(
    tmux: &T,
    args: SendArgs,
    answer: &Answer,
    file: &permissions::Loaded,
) -> Result<(), (i32, String)> {
    let pane = PaneId::parse(&args.target)
        .map_err(|_| (EXIT_USAGE, format!("not a pane id: {}", args.target)))?;
    let mut keys = args.keys;
    if keys.is_empty() {
        return Err((EXIT_USAGE, "keys required".into()));
    }
    // A paste drops its controls below; typed keys with one are refused.
    if !args.paste {
        ask::check_typed_keys(&keys).map_err(|why| (EXIT_USAGE, why))?;
    }
    if args.paste {
        let Some(text) = prepare_paste_keys(&keys) else {
            answer.done(
                &[("sent", "false".into())],
                "nothing to paste: the text held only control characters",
            );
            return Ok(());
        };
        keys = vec![text];
    }
    let wait = if args.wait {
        Some(wait::Wait {
            stall: Duration::from_secs(args.stall_after),
            limit: wait::duration(&args.wait_for)?,
        })
    } else {
        None
    };
    let delivery = Delivery {
        pane: &pane,
        keys: &keys,
        paste: args.paste,
        wait,
        also: None,
        inbox: args.inbox,
    };
    // A claim to the target pane would deliver with no rule read and nobody
    // asked.
    let caller_pane = verified_pane(tmux, args.caller_pane.as_deref()).await;
    let route = Route {
        caller_pane,
        process: args.caller_process.as_deref(),
        timeout: args.timeout,
        file,
    };
    if args.queue {
        let stall = Duration::from_secs(args.stall_after);
        return queued::send(tmux, delivery, &route, stall, answer).await;
    }
    route.send(tmux, &delivery, answer).await
}

/// Who sends, how long a question may wait for its answer, and the user's
/// permissions file.
struct Route<'a> {
    caller_pane: Option<PaneId>,
    process: Option<&'a str>,
    timeout: Option<u64>,
    file: &'a permissions::Loaded,
}

impl Route<'_> {
    /// Into the caller's own pane at once; into another once the user's
    /// permissions file, the pane's rules or its user allow it.
    async fn send<T: ask::Tmux>(
        &self,
        tmux: &T,
        delivery: &Delivery<'_>,
        answer: &Answer,
    ) -> Result<(), (i32, String)> {
        let pane = delivery.pane;
        if self.caller_pane.as_ref() == Some(pane) {
            return delivery.deliver(tmux, answer).await;
        }
        let caller = self.caller(tmux).await;
        let rules = SendRules::read(tmux, pane).await.map_err(failed)?;
        // The user's permissions file can refuse the send, or have it asked
        // where an option would skip the question. It skips none.
        let verdict = self.file.check_send(permissions::Send {
            callers: &[&caller],
            program: &rules.program,
            keys: delivery.keys,
            paste: delivery.paste,
        });
        if let Decision::Deny(why) = &verdict {
            return Err((EXIT_FAILED, format!("{why}; nothing sent")));
        }
        if verdict == Decision::NoOpinion && rules.skip_question(&[&caller], pane) {
            delivery.deliver(tmux, answer).await?;
            return rules.mark_unread(tmux, pane).await.map_err(failed);
        }
        put_question(
            tmux,
            pane,
            &caller,
            delivery.keys,
            &rules,
            self.timeout,
            answer,
        )
        .await?;
        delivery.deliver(tmux, answer).await
    }

    async fn caller<T: ask::Tmux>(&self, tmux: &T) -> String {
        caller_name(tmux, self.caller_pane.as_ref(), self.process).await
    }
}

/// Ask the user in `pane` whether `caller` may type `keys`, and wait for the
/// answer: `Ok` for a yes, and the exit code and message of every other end.
async fn put_question<T: ask::Tmux>(
    tmux: &T,
    pane: &PaneId,
    caller: &str,
    keys: &[String],
    rules: &SendRules,
    timeout: Option<u64>,
    answer: &Answer,
) -> Result<(), (i32, String)> {
    let deadline = timeout.map(|s| Deadline::after(Duration::from_secs(s)));
    let mut sig = Interrupt::register();
    let question = Question::new(pane, &std::process::id().to_string(), caller, keys, rules);
    let asked = async {
        ask::wait_turn(tmux, pane, deadline).await?;
        // A pane at a prompt is not asked over: the user would be asked to
        // let keys answer it. It is checked again as the keys go in.
        if ask::at_prompt(tmux, pane).await? {
            return Err(Refused::AtPrompt(pane.clone()));
        }
        question.put_up(tmux).await?;
        // Pane output is what makes the backend re-list the panes promptly:
        // a question asked from a silent pane would otherwise wait for the
        // idle heartbeat to appear.
        eprintln!(
            "tmuxy: waiting for {pane} to allow sending: {}",
            keys.join(" ")
        );
        question.answer(tmux, deadline).await
    };
    let Some(outcome) = or_interrupted(asked, sig.wait()).await else {
        question.take_down(tmux).await;
        if answer.is_json() {
            answer.fail(130, "interrupted");
        }
        std::process::exit(130);
    };
    // Down before the keys land, so they are never typed under the overlay.
    question.take_down(tmux).await;
    outcome.map_err(|refused| {
        let code = match refused {
            Refused::Gone(_) => EXIT_TARGET,
            _ => EXIT_FAILED,
        };
        (code, refused.to_string())
    })
}

/// The pane the caller claims to run in, once this process is seen to run
/// there: the flag is the caller's to write.
pub(crate) async fn verified_pane<T: ask::Tmux>(tmux: &T, claimed: Option<&str>) -> Option<PaneId> {
    let pane = PaneId::parse(claimed?).ok()?;
    runs_in(tmux, &pane).await.then_some(pane)
}

/// Whether this process runs in `pane`: the pane's own process is this one
/// or an ancestor of it.
async fn runs_in<T: ask::Tmux>(tmux: &T, pane: &PaneId) -> bool {
    ask::pane_read(tmux, pane, "#{pane_pid}")
        .await
        .ok()
        .and_then(|pid| pid.trim().parse().ok())
        .is_some_and(crate::permissions_file::runs_under)
}

/// Who is asking: the program in front in the caller's pane (an agent's own
/// name, not the shell it runs commands through), else the caller's process.
/// Typed at a prompt, the program in front is this CLI itself, which names
/// nobody: the caller is then the shell it was typed into, its process.
pub(crate) async fn caller_name<T: ask::Tmux>(
    tmux: &T,
    pane: Option<&PaneId>,
    process: Option<&str>,
) -> String {
    let from_pane = match pane {
        Some(pane) => ask::pane_read(tmux, pane, "#{pane_current_command}")
            .await
            .unwrap_or_default(),
        None => String::new(),
    };
    let from_pane = from_pane.trim();
    let from_pane = if tmuxy_core::program::is_own_name(from_pane) {
        ""
    } else {
        from_pane
    };
    // A login shell's process is `-zsh` on macOS; tmux drops the dash too.
    let process = process.unwrap_or_default().trim().trim_start_matches('-');
    let name = [from_pane, process]
        .into_iter()
        .find(|name| !name.is_empty())
        .map(|name| tmuxy_core::program::program_name(name).to_string());
    name.unwrap_or_else(|| "a script".to_string())
}

/// Race `work` against `cancel`, always preferring `cancel` when both are
/// ready at the same poll (e.g. a process-group SIGTERM that kills a child
/// tmux subprocess and causes `work` to return `Gone` at the same moment).
pub(crate) async fn or_interrupted<T>(
    work: impl std::future::Future<Output = T>,
    cancel: impl std::future::Future<Output = ()>,
) -> Option<T> {
    tokio::select! {
        biased;
        () = cancel => None,
        out = work => Some(out),
    }
}

/// Signals that end a waiting sender or asker: registered before polling so a
/// signal arriving during a synchronous tmux subprocess is already queued.
pub(crate) struct Interrupt {
    signals: Option<[tokio::signal::unix::Signal; 4]>,
}

impl Interrupt {
    pub(crate) fn register() -> Self {
        use tokio::signal::unix::{signal, SignalKind};
        let signals = match (
            signal(SignalKind::interrupt()),
            signal(SignalKind::terminate()),
            signal(SignalKind::hangup()),
            signal(SignalKind::quit()),
        ) {
            (Ok(int), Ok(term), Ok(hup), Ok(quit)) => Some([int, term, hup, quit]),
            _ => None,
        };
        Self { signals }
    }

    pub(crate) async fn wait(&mut self) {
        let Some([int, term, hup, quit]) = self.signals.as_mut() else {
            return std::future::pending().await;
        };
        tokio::select! {
            _ = int.recv() => {}
            _ = term.recv() => {}
            _ = hup.recv() => {}
            _ = quit.recv() => {}
        }
    }
}

fn failed(e: CommandError) -> (i32, String) {
    (EXIT_FAILED, e.error)
}

struct Delivery<'a> {
    pane: &'a PaneId,
    keys: &'a [String],
    paste: bool,
    wait: Option<wait::Wait>,
    /// A tmux format the guard checks too, as the keys go in.
    also: Option<String>,
    /// Post to the agent's inbox rather than type (`send_cli/inbox.rs`).
    inbox: bool,
}

impl Delivery<'_> {
    async fn deliver<T: ask::Tmux>(&self, tmux: &T, answer: &Answer) -> Result<(), (i32, String)> {
        // The program in front as the keys go in: a wait ends only for it.
        let pinned = match self.wait {
            Some(_) => {
                wait::refuse_busy(tmux, self.pane).await?;
                Some(wait::occupant(tmux, self.pane).await?)
            }
            None => None,
        };
        if self.inbox {
            inbox::post(tmux, self.pane, self.keys, self.also.as_deref()).await?;
        } else {
            self.type_in(tmux).await?;
        }
        let settled = match (self.wait, &pinned) {
            (Some(how), Some(pinned)) => Some(wait::settle(tmux, self.pane, pinned, how).await?),
            _ => None,
        };
        let mut fields = vec![
            ("paneId", cli_json::string(self.pane.as_str())),
            ("sent", "true".into()),
        ];
        if let Some(state) = &settled {
            fields.push(("settled", cli_json::string(state)));
        }
        let said = match &settled {
            Some(state) => format!(
                "sent to {} and it finished ({state}): {}",
                self.pane,
                self.keys.join(" ")
            ),
            None => format!("sent to {}: {}", self.pane, self.keys.join(" ")),
        };
        answer.done(&fields, &said);
        Ok(())
    }

    /// Type the keys, or paste them, through the guard.
    async fn type_in<T: ask::Tmux>(&self, tmux: &T) -> Result<(), (i32, String)> {
        // Every send, the caller's own pane included, goes in through
        // `ask::deliver`, which types nothing into a pane at a prompt.
        let buffer = self.paste.then(|| {
            format!(
                "{}{}",
                tmuxy_core::constants::CLI_PASTE_BUFFER_PREFIX,
                std::process::id()
            )
        });
        let Some(buffer) = &buffer else {
            // Typed keys: an Enter after text goes in a write of its own.
            return ask::deliver_keys_when(tmux, self.pane, self.keys, self.also.as_deref())
                .await
                .map_err(|refused| (EXIT_FAILED, refused.to_string()));
        };
        let command = {
            load_buffer(buffer, &self.keys.concat()).map_err(|e| (EXIT_FAILED, e))?;
            // -p: bracketed when the program in the pane asked for it
            // (?2004h), so a multi-line paste is inserted rather than run a
            // line at a time.
            [
                "paste-buffer",
                "-p",
                "-d",
                "-b",
                buffer,
                "-t",
                self.pane.as_str(),
            ]
            .map(String::from)
            .to_vec()
        };
        if let Err(refused) =
            ask::deliver_when(tmux, self.pane, command, self.also.as_deref()).await
        {
            let drop = ["delete-buffer", "-b", buffer].map(String::from).to_vec();
            let _ = ask::Tmux::mutate(tmux, vec![drop]).await;
            return Err((EXIT_FAILED, refused.to_string()));
        }
        Ok(())
    }
}

/// `text` into a named tmux buffer, from stdin: `load-buffer` changes no
/// window, pane or client, so it runs as a plain client.
///
/// It is the one tmux call here that does not go through [`ask::Tmux`], so a
/// test's fake does not stand in for it: under test it reaches no tmux.
#[cfg(test)]
fn load_buffer(_buffer: &str, _text: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(test))]
fn load_buffer(buffer: &str, text: &str) -> Result<(), String> {
    use std::io::Write;
    let mut child = tmuxy_core::session::tmux_command()
        .args(["load-buffer", "-b", buffer, "-"])
        .stdin(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("running tmux: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(text.as_bytes())
            .map_err(|e| format!("writing the paste: {e}"))?;
    }
    match child.wait() {
        Ok(status) if status.success() => Ok(()),
        _ => Err("tmux could not load the paste".into()),
    }
}

/// A paste arrives between the bracketed-paste markers, and a program that
/// parses its input as ECMA-48 ends the paste on any spelling of the end
/// marker: `ESC [ 0201 ~` and the 8-bit CSI `U+009B 201 ~` as well as the
/// literal one. Without ESC and C1 nothing in the text can start an escape
/// sequence, so every control goes but tab, LF and CR: the rest of C0, DEL,
/// and C1 — the same rule as the client's paste (`withoutControls`,
/// `packages/tmuxy-ui/src/domain/commandHelpers.ts`).
/// Join `--paste` words with single spaces and drop control characters other
/// than tab, LF and CR, matching what `pane paste` delivers.
pub(crate) fn prepare_paste_keys(keys: &[String]) -> Option<String> {
    let text = without_controls(&keys.join(" "));
    (!text.is_empty()).then_some(text)
}

fn without_controls(text: &str) -> String {
    text.chars()
        .filter(|&c| !c.is_control() || matches!(c, '\t' | '\n' | '\r'))
        .collect()
}

mod inbox;
mod queued;
mod wait;

pub use queued::{run as run_queue, QueueArgs};
pub(crate) use wait::duration;

#[cfg(test)]
mod tests;
