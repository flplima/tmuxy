//! A page's methods, for the three doors that reach them: the app's host
//! commands (`pane_methods`, `call_page_method`), the MCP tools of the same
//! names, and `tmuxy pane call`. The runner is `plugins::methods`; this is
//! what the doors share around it, so they cannot drift: the pane's facts
//! read in band, the list, a call on a blocking thread, the cap on calls in
//! flight, and the nudge that tells the page's preview to look at its files.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;

use crate::ask::Argv;
use crate::constants::tmux_options::{
    PANE_PREVIEW, PANE_PREVIEW_DATA, PANE_PREVIEW_SOURCE, PANE_WIDGET,
};
use crate::control_mode::{query, MonitorCommandSender};
use crate::paths::Layout;
use crate::plugins::manifest::Method;
use crate::plugins::methods::{self, Call, CallError, PaneFacts, Ran};
use crate::plugins::registry::Registry;
use crate::{tmux_quote, CommandError, PaneId};

use super::pane_previews_format;

/// The most a call's arguments take when the app sends them.
pub const APP_MAX_ARGS_BYTES: usize = 16 * 1024;
/// The most calls one pane has in flight: one running, the rest waiting for
/// the pane's lock.
pub const MAX_IN_FLIGHT: usize = 4;
/// How much of a failed command's stderr an error carries.
const STDERR_TAIL_BYTES: usize = 512;

/// What every door asks tmux of a pane, on one line: its widget tag, its
/// document, its data file, the file its plugin's opener opened and the
/// server's socket, tab-separated. One line,
/// because an empty answer leaves no line behind in a reply
/// (`control_mode/state/command_response.rs`): five reads would lose the
/// place of a value tmux has not set, and a page with no data file would be
/// given the socket's path as one.
pub fn pane_facts_format() -> String {
    format!(
        "#{{{PANE_WIDGET}}}\t#{{{PANE_PREVIEW}}}\t#{{{PANE_PREVIEW_DATA}}}\t#{{{PANE_PREVIEW_SOURCE}}}\t#{{socket_path}}"
    )
}

/// The in-band read of [`pane_facts_format`], as [`parse_facts`] reads it.
pub fn facts_query(pane: &PaneId) -> String {
    format!(
        "display-message -p -t {pane} {}",
        tmux_quote(&pane_facts_format())
    )
}

/// What a pane says about itself, owned: [`PaneFacts`] borrows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OwnedFacts {
    pub pane: String,
    pub socket: String,
    pub widget: String,
    pub preview: String,
    pub data: String,
    pub source: String,
}

impl OwnedFacts {
    pub fn facts(&self) -> PaneFacts<'_> {
        PaneFacts {
            pane: &self.pane,
            socket: &self.socket,
            widget: &self.widget,
            preview: &self.preview,
            data: &self.data,
            source: &self.source,
        }
    }
}

/// Parse tmux's answer to [`pane_facts_format`]. A line that is not its
/// five fields (a tab in a path, or the four of an older shape) names no
/// page: nothing is guessed.
pub fn parse_facts(pane: &PaneId, answer: &str) -> OwnedFacts {
    let line = answer.lines().next().unwrap_or_default();
    let fields: Vec<&str> = line.split('\t').collect();
    let field = |at: usize| match fields.len() {
        5 => fields[at].trim().to_string(),
        _ => String::new(),
    };
    OwnedFacts {
        pane: pane.to_string(),
        widget: field(0),
        preview: field(1),
        data: field(2),
        source: field(3),
        socket: field(4),
    }
}

/// The pane's facts, asked of tmux on the control connection.
pub async fn read_facts(
    tx: &MonitorCommandSender,
    pane: &PaneId,
) -> Result<OwnedFacts, CommandError> {
    super::refuse_remote()?;
    let answer = query(tx, &facts_query(pane))
        .await
        .map_err(|e| e.context("Failed to read the pane"))?;
    Ok(parse_facts(pane, &answer))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MethodArgInfo {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub optional: bool,
}

/// A method as a client lists it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MethodInfo {
    pub name: String,
    pub title: Option<String>,
    pub args: Vec<MethodArgInfo>,
}

impl MethodInfo {
    pub fn of(method: &Method) -> Self {
        Self {
            name: method.name.clone(),
            title: method.title.clone(),
            args: method
                .args
                .iter()
                .map(|a| MethodArgInfo {
                    name: a.name.clone(),
                    kind: a.kind.as_str().to_string(),
                    optional: a.optional,
                })
                .collect(),
        }
    }
}

fn unavailable(what: &str, e: impl std::fmt::Display) -> CommandError {
    CommandError::unavailable(format!("{what}: {e}"))
}

/// The methods of the page `facts` names; none for a pane that shows no
/// plugin's page with methods.
pub fn list_for(dirs: &Layout, facts: &PaneFacts<'_>) -> Result<Vec<MethodInfo>, CommandError> {
    let registry = Registry::load(dirs).map_err(|e| unavailable("Failed to load plugins", e))?;
    match methods::page_of(&registry, facts) {
        Ok(page) => Ok(page.methods.into_iter().map(MethodInfo::of).collect()),
        Err(CallError::NotAPage(_)) => Ok(Vec::new()),
        Err(e) => Err(refusal(e)),
    }
}

/// `pane_methods`, as the app and the MCP tool answer it: none over ssh, where
/// the page and its plugin are the remote machine's.
pub async fn list(
    tx: &MonitorCommandSender,
    dirs: Layout,
    pane: &PaneId,
) -> Result<Vec<MethodInfo>, CommandError> {
    if super::refuse_remote().is_err() {
        return Ok(Vec::new());
    }
    let owned = read_facts(tx, pane).await?;
    tokio::task::spawn_blocking(move || list_for(&dirs, &owned.facts()))
        .await
        .map_err(|e| unavailable("method list task failed", e))?
}

/// Why a call did not run, as the error a client is answered with.
pub fn refusal(error: CallError) -> CommandError {
    match error {
        CallError::NotAPage(why) => CommandError::forbidden(why),
        CallError::NoMethod { .. } | CallError::BadArgs(_) => {
            CommandError::invalid(error.to_string())
        }
        CallError::Failed(why) => CommandError::unavailable(why),
    }
}

/// How many calls each pane has in flight, kept by the host.
#[derive(Debug, Default)]
pub struct CallSlots {
    in_flight: Mutex<HashMap<PaneId, usize>>,
}

/// A place among a pane's calls, given back when it drops.
#[derive(Debug)]
pub struct Slot<'a> {
    slots: &'a CallSlots,
    pane: PaneId,
}

impl CallSlots {
    /// A place for one more call on `pane`, or a refusal at once when
    /// [`MAX_IN_FLIGHT`] are in flight.
    pub fn enter(&self, pane: &PaneId) -> Result<Slot<'_>, CommandError> {
        let mut map = self.in_flight.lock().unwrap_or_else(|e| e.into_inner());
        let count = map.entry(pane.clone()).or_insert(0);
        if *count >= MAX_IN_FLIGHT {
            return Err(CommandError::unavailable(format!(
                "too many calls waiting on {pane}"
            )));
        }
        *count += 1;
        Ok(Slot {
            slots: self,
            pane: pane.clone(),
        })
    }
}

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        let mut map = self
            .slots
            .in_flight
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(count) = map.get_mut(&self.pane) {
            *count -= 1;
            if *count == 0 {
                map.remove(&self.pane);
            }
        }
    }
}

/// What a door asks for.
#[derive(Debug, Clone)]
pub struct Request {
    pub pane: PaneId,
    pub method: String,
    /// One JSON object, as text.
    pub args: String,
    pub timeout: Duration,
}

/// Run a call, then nudge the pane's preview if its command ran. Checked
/// before anything runs: a place among the pane's calls, the pane and its
/// page, the method, the arguments.
pub async fn call(
    tx: &MonitorCommandSender,
    slots: &CallSlots,
    dirs: Layout,
    request: Request,
) -> Result<Ran, CommandError> {
    let _slot = slots.enter(&request.pane)?;
    let owned = read_facts(tx, &request.pane).await?;
    let pane = request.pane.clone();
    let ran = tokio::task::spawn_blocking(move || {
        let registry = Registry::load(&dirs)
            .map_err(|e| CallError::Failed(format!("Failed to load plugins: {e}")))?;
        methods::call(
            &dirs,
            &registry,
            &Call {
                facts: owned.facts(),
                method: &request.method,
                args: &request.args,
                timeout: request.timeout,
            },
        )
    })
    .await
    .map_err(|e| unavailable("method call task failed", e))?
    .map_err(refusal)?;
    nudge(tx, &pane).await;
    Ok(ran)
}

/// `call_page_method`: the app's door, which takes 16 KiB of arguments and
/// answers nothing on exit 0.
pub async fn call_from_app(
    tx: &MonitorCommandSender,
    slots: &CallSlots,
    dirs: Layout,
    pane: PaneId,
    method: String,
    args: String,
) -> Result<(), CommandError> {
    if args.len() > APP_MAX_ARGS_BYTES {
        return Err(CommandError::invalid(format!(
            "the arguments are {} bytes; the limit is {APP_MAX_ARGS_BYTES}",
            args.len()
        )));
    }
    let request = Request {
        pane,
        method,
        args,
        timeout: methods::DEFAULT_TIMEOUT,
    };
    let ran = call(tx, slots, dirs, request).await?;
    if ran.status == 0 {
        return Ok(());
    }
    Err(CommandError::unavailable(format!(
        "the method exited with status {}{}",
        ran.status,
        stderr_tail(&ran.stderr)
    )))
}

/// The end of a command's stderr, as `: <text>`, or nothing.
fn stderr_tail(stderr: &str) -> String {
    let text = stderr.trim();
    let mut start = text.len().saturating_sub(STDERR_TAIL_BYTES);
    while !text.is_char_boundary(start) {
        start += 1;
    }
    match &text[start..] {
        "" => String::new(),
        tail => format!(": {tail}"),
    }
}

/// The commands that type one empty line into `pane`, only while it still
/// runs the preview: the guard and the paste are in one list, as a page's
/// emit line is (`previewLine` in the UI). A pane whose preview ended is a
/// shell, and the line is dropped. The line is a paste, so its Enter reaches
/// that pane alone, not every pane of a synchronized window.
pub fn nudge_commands(pane: &PaneId) -> Vec<Argv> {
    let buffer = format!("tmuxy-nudge-{}", pane.as_str().trim_start_matches('%'));
    let words = |list: &[&str]| list.iter().map(|w| (*w).to_string()).collect::<Argv>();
    vec![
        words(&["set-buffer", "-b", &buffer, "\n"]),
        words(&[
            "if-shell",
            "-F",
            "-t",
            pane.as_str(),
            &pane_previews_format(),
            &format!("paste-buffer -d -b {buffer} -t {pane}"),
            &format!("delete-buffer -b {buffer}"),
        ]),
    ]
}

/// [`nudge_commands`] as one control-mode line.
pub fn nudge_line(pane: &PaneId) -> String {
    nudge_commands(pane)
        .iter()
        .map(|argv| {
            argv.iter()
                .map(|word| tmux_quote(word))
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect::<Vec<_>>()
        .join(" ; ")
}

/// Tell `pane`'s preview to look at its files now: it checks them once a
/// second, and an empty line wakes it at once. Best effort.
pub async fn nudge(tx: &MonitorCommandSender, pane: &PaneId) {
    if let Err(e) = query(tx, &nudge_line(pane)).await {
        tracing::debug!(%pane, error = %e, "could not nudge the page's preview");
    }
}

#[cfg(test)]
mod tests;
