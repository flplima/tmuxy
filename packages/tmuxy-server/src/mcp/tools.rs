//! Each tool is the CLI command of the same name (the table in docs/MCP.md).
//! An agent acts beside the user, so nothing here moves the user's focus:
//! a split, a tab and a float open without taking the keyboard.

use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tmuxy_core::CommandError;

mod methods;
mod open;
mod read;
mod schemas;

use methods::{pane_call, pane_methods, CallArgs, MethodsArgs};
#[cfg(test)]
pub(super) use open::{
    float_spec, kill_refusal, preview_path, split_command, tab_command, FloatPosition,
    SplitDirection,
};
use open::{
    open_preview, pane_float, pane_kill, pane_send_keys, pane_split, tab_create, KillArgs,
    PreviewArgs, SendArgs, SplitArgs,
};
pub(super) use open::{FloatArgs, TabArgs};
#[cfg(test)]
pub(super) use read::{find_on_screen, screen_pattern, trim_screen};
use read::{pane_capture, pane_list, pane_wait_for, status, CaptureArgs, PaneListArgs, WaitArgs};
use schemas::*;

use super::tmux::Tmux;
use super::Caller;
use crate::state::AppState;

pub(super) struct Tool {
    pub name: &'static str,
    title: &'static str,
    description: &'static str,
    /// Whether it changes the session; a `?read-only` endpoint lists only the
    /// tools that do not.
    pub changes: bool,
    /// Whether what it changes can be lost (a killed pane's program).
    destructive: bool,
    schema: fn() -> Value,
}

pub(super) const TOOLS: &[Tool] = &[
    Tool {
        name: "status",
        title: "Session status",
        description: "The tmux session tmuxy shows: its name, tmux's version, the focused tab \
                      and pane, how many tabs and panes it has, and how many browser windows \
                      are watching it.",
        changes: false,
        destructive: false,
        schema: no_arguments,
    },
    Tool {
        name: "pane_list",
        title: "List panes",
        description: "Every pane of the session — in tabs, floats and sidebars — with its id, \
                      tab, kind, size, the program in front, its title and label, what it \
                      says it is doing (state, empty when it says nothing), its folder (cwd), \
                      and which one the user has focused (active). A widget adds `widget`; a page \
                      (`tmuxy open`) adds `file`, its absolute path.",
        changes: false,
        destructive: false,
        schema: pane_list_schema,
    },
    Tool {
        name: "tab_list",
        title: "List tabs",
        description: "The session's tabs, with their id, index, name, pane count and which one \
                      is in front.",
        changes: false,
        destructive: false,
        schema: no_arguments,
    },
    Tool {
        name: "pane_capture",
        title: "Read a pane",
        description: "What a pane's screen shows, as plain text, with the cursor position. \
                      `scrollback` adds that many lines of history above the screen. On a page \
                      pane (it has a `file`) it answers the page's file as written, with \
                      `widget`, `file`, `kind`, `dataFile` and `data`.",
        changes: false,
        destructive: false,
        schema: pane_capture_schema,
    },
    Tool {
        name: "pane_wait_for",
        title: "Wait for output",
        description: "Wait until a pane's screen matches a regular expression (Rust regex \
                      syntax), up to `timeout_seconds` (default 30, at most 600). Answers the \
                      matching line; fails with the screen's last lines on a timeout. On a \
                      page pane it matches the file, read again each poll.",
        changes: false,
        destructive: false,
        schema: pane_wait_for_schema,
    },
    Tool {
        name: "pane_methods",
        title: "List a page's methods",
        description: "The methods the page a pane shows declares in its plugin's manifest: \
                      each one's name, title and arguments (name, type, whether optional). \
                      Empty for a pane that shows no such page. Call one with pane_call.",
        changes: false,
        destructive: false,
        schema: pane_methods_schema,
    },
    Tool {
        name: "pane_split",
        title: "Split a pane",
        description: "Split a pane (the focused one by default) to the right or below, \
                      optionally running a shell command in the new pane. Answers the new \
                      pane's id. The user's focus stays where it is.",
        changes: true,
        destructive: false,
        schema: pane_split_schema,
    },
    Tool {
        name: "pane_send_keys",
        title: "Type into a pane",
        description: "Type keys into a pane, as tmux send-keys does: each entry is literal text \
                      or a key name (Enter, Escape, C-c, Up, …), sent in order with nothing \
                      between them. The user is asked in that pane first (unless they turned \
                      that off), and this waits for their answer: it fails, sending nothing, \
                      when they decline or `timeout_seconds` (default 120, at most 600) passes.",
        changes: true,
        destructive: false,
        schema: pane_send_keys_schema,
    },
    Tool {
        name: "pane_call",
        title: "Call a page's method",
        description: "Run one of the methods pane_methods lists for the page a pane shows, \
                      with `args` (a JSON object) checked against what the method declares. \
                      Answers its exit status, its output (stdout) and stderr, once it ends or \
                      `timeout_seconds` (default 10, at most 600) passes. A method is a program \
                      the user accepted when they installed the plugin: nothing is asked. The \
                      page is then told to look at its data file.",
        changes: true,
        destructive: false,
        schema: pane_call_schema,
    },
    Tool {
        name: "pane_float",
        title: "Open a float",
        description: "Open a floating pane over the current tab — centred, or as a drawer \
                      docked to an edge — with a shell, or running a shell command. Answers its \
                      pane id.",
        changes: true,
        destructive: false,
        schema: pane_float_schema,
    },
    Tool {
        name: "tab_create",
        title: "Open a tab",
        description: "Open a new tab, optionally named and running a shell command, without \
                      switching to it. Answers its tab id.",
        changes: true,
        destructive: false,
        schema: tab_create_schema,
    },
    Tool {
        name: "open_preview",
        title: "Preview a file",
        description: "Show a local Markdown (.md, mermaid included) or HTML file rendered in a \
                      float, following the file as it changes. The path must be absolute.",
        changes: true,
        destructive: false,
        schema: open_preview_schema,
    },
    Tool {
        name: "pane_kill",
        title: "Close a pane",
        description: "Close a pane, ending the program in it.",
        changes: true,
        destructive: true,
        schema: pane_kill_schema,
    },
];

pub(super) fn listed(read_only: bool) -> Vec<Value> {
    TOOLS
        .iter()
        .filter(|tool| !(read_only && tool.changes))
        .map(|tool| {
            json!({
                "name": tool.name,
                "title": tool.title,
                "description": tool.description,
                "inputSchema": (tool.schema)(),
                "annotations": {
                    "title": tool.title,
                    "readOnlyHint": !tool.changes,
                    "destructiveHint": tool.destructive,
                    "idempotentHint": !tool.changes,
                    "openWorldHint": false,
                },
            })
        })
        .collect()
}

pub(super) fn find(name: &str, read_only: bool) -> Option<&'static Tool> {
    TOOLS
        .iter()
        .find(|tool| tool.name == name && !(read_only && tool.changes))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EmptyArgs {}

pub(super) enum ParsedCall {
    Status,
    PaneList(PaneListArgs),
    TabList,
    PaneCapture(CaptureArgs),
    PaneWaitFor(WaitArgs),
    PaneMethods(MethodsArgs),
    PaneCall(CallArgs),
    PaneSplit(SplitArgs),
    PaneSendKeys(SendArgs),
    PaneFloat(FloatArgs),
    TabCreate(TabArgs),
    OpenPreview(PreviewArgs),
    PaneKill(KillArgs),
}

pub(super) fn parse(name: &str, arguments: &Value) -> Result<ParsedCall, String> {
    match name {
        "status" => {
            let _: EmptyArgs = args(arguments)?;
            Ok(ParsedCall::Status)
        }
        "pane_list" => Ok(ParsedCall::PaneList(args(arguments)?)),
        "tab_list" => {
            let _: EmptyArgs = args(arguments)?;
            Ok(ParsedCall::TabList)
        }
        "pane_capture" => Ok(ParsedCall::PaneCapture(args(arguments)?)),
        "pane_wait_for" => Ok(ParsedCall::PaneWaitFor(args(arguments)?)),
        "pane_methods" => Ok(ParsedCall::PaneMethods(args(arguments)?)),
        "pane_call" => Ok(ParsedCall::PaneCall(args(arguments)?)),
        "pane_split" => Ok(ParsedCall::PaneSplit(args(arguments)?)),
        "pane_send_keys" => Ok(ParsedCall::PaneSendKeys(args(arguments)?)),
        "pane_float" => Ok(ParsedCall::PaneFloat(args(arguments)?)),
        "tab_create" => Ok(ParsedCall::TabCreate(args(arguments)?)),
        "open_preview" => Ok(ParsedCall::OpenPreview(args(arguments)?)),
        "pane_kill" => Ok(ParsedCall::PaneKill(args(arguments)?)),
        _ => Err(format!("unknown tool: {name}")),
    }
}

pub(super) async fn call(
    parsed: ParsedCall,
    state: &Arc<AppState>,
    caller: &Caller,
) -> Result<Value, CommandError> {
    let tmux = Tmux::attach(state, &caller.session).await?;
    exec(parsed, &tmux, caller).await
}

#[cfg(test)]
pub(super) async fn run(
    name: &str,
    tmux: &Tmux,
    caller: &Caller,
    arguments: &Value,
) -> Result<Value, CommandError> {
    let parsed = parse(name, arguments).map_err(CommandError::invalid)?;
    exec(parsed, tmux, caller).await
}

async fn exec(parsed: ParsedCall, tmux: &Tmux, caller: &Caller) -> Result<Value, CommandError> {
    match parsed {
        ParsedCall::Status => status(tmux, caller).await,
        ParsedCall::PaneList(a) => pane_list(tmux, a).await,
        ParsedCall::TabList => Ok(json!({ "tabs": tmux.tabs().await? })),
        ParsedCall::PaneCapture(a) => pane_capture(tmux, a).await,
        ParsedCall::PaneWaitFor(a) => pane_wait_for(tmux, a).await,
        ParsedCall::PaneMethods(a) => pane_methods(tmux, a).await,
        ParsedCall::PaneCall(a) => pane_call(tmux, a).await,
        ParsedCall::PaneSplit(a) => pane_split(tmux, a).await,
        ParsedCall::PaneSendKeys(a) => pane_send_keys(tmux, caller, a).await,
        ParsedCall::PaneFloat(a) => pane_float(tmux, a).await,
        ParsedCall::TabCreate(a) => tab_create(tmux, a).await,
        ParsedCall::OpenPreview(a) => open_preview(tmux, a).await,
        ParsedCall::PaneKill(a) => pane_kill(tmux, a).await,
    }
}

fn args<T: for<'de> Deserialize<'de>>(arguments: &Value) -> Result<T, String> {
    serde_json::from_value(arguments.clone()).map_err(|e| format!("invalid arguments: {e}"))
}

fn timeout(seconds: Option<u64>, default: Duration, max: Duration) -> Duration {
    seconds.map_or(default, Duration::from_secs).min(max)
}
