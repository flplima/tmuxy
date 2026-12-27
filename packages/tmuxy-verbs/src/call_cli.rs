//! `tmuxy pane call`: run a method a plugin declares for the page a pane
//! shows (`tmuxy_core::plugins::methods`), and print its answer. Exit 0 the
//! command exited 0 · 1 it exited with another status, timed out or could not
//! start · 2 bad command line: arguments that fail the check, a method the
//! page does not have, a bad `--for` · 3 no such pane, or one that is not a
//! page with methods. Nothing runs for 2 and 3. Only the tmux server is
//! needed: no client has to be attached.

use std::io::Write;

use tmuxy_core::ask::{self, Tmux};
use tmuxy_core::cli_contract::{json_failure, json_ok};
use tmuxy_core::constants::tmux_options::{PANE_PREVIEW, PANE_PREVIEW_DATA, PANE_WIDGET};
use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::manifest::Method;
use tmuxy_core::plugins::methods::{self, Call, CallError, PaneFacts, Ran};
use tmuxy_core::plugins::registry::Registry;
use tmuxy_core::preview;
use tmuxy_core::PaneId;

use crate::cli_json::{self, EXIT_FAILED, EXIT_TARGET, EXIT_USAGE};
use crate::send_cli;

#[derive(clap::Args, Debug)]
pub struct CallArgs {
    /// The pane showing the page (a pane id).
    #[arg(long)]
    target: String,
    /// The method to call.
    #[arg(long)]
    method: Option<String>,
    /// The arguments: one JSON object. Default: an empty one.
    #[arg(long, allow_hyphen_values = true)]
    args: Option<String>,
    /// List the page's methods instead of calling one.
    #[arg(long)]
    list: bool,
    /// How long the call may take, waiting for its turn included (`30s`, `10m`).
    #[arg(long = "for")]
    wait_for: Option<String>,
    /// Answer in JSON.
    #[arg(long)]
    json: bool,
}

/// What a verb prints and the code it exits with.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Rendered {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

pub async fn run(args: CallArgs) {
    // A command that exits without reading its stdin must not end this
    // process with SIGPIPE while the arguments are written to it.
    #[cfg(unix)]
    // SAFETY: signal(2) with SIG_IGN installs no handler code.
    unsafe {
        libc::signal(libc::SIGPIPE, libc::SIG_IGN);
    }
    let json = args.json;
    let rendered = match go(&ask::Subprocess, &Layout::current(), args).await {
        Ok(rendered) => rendered,
        Err((code, message)) => failure(json, code, &message, &[]),
    };
    let _ = std::io::stdout().write_all(rendered.stdout.as_bytes());
    let _ = std::io::stderr().write_all(rendered.stderr.as_bytes());
    std::process::exit(rendered.code);
}

/// What a call asks tmux of a pane: its widget, its page, the page's data
/// file and the server's socket, tab-separated.
fn format() -> String {
    format!("#{{{PANE_WIDGET}}}\t#{{{PANE_PREVIEW}}}\t#{{{PANE_PREVIEW_DATA}}}\t#{{socket_path}}")
}

async fn go<T: Tmux>(tmux: &T, dirs: &Layout, args: CallArgs) -> Result<Rendered, (i32, String)> {
    let pane = PaneId::parse(&args.target)
        .map_err(|_| (EXIT_USAGE, format!("not a pane id: {}", args.target)))?;
    let timeout = match args.wait_for.as_deref() {
        Some(text) => send_cli::duration(text)?,
        None => methods::DEFAULT_TIMEOUT,
    };
    let name = match (args.list, args.method.as_deref()) {
        (true, None) => None,
        (true, Some(_)) => return Err((EXIT_USAGE, "--list takes no method".into())),
        (false, Some(name)) => Some(name),
        (false, None) => return Err((EXIT_USAGE, "a method (or --list) is required".into())),
    };
    let said = ask::pane_read(tmux, &pane, &format())
        .await
        .map_err(|_| (EXIT_TARGET, format!("no such pane: {pane}")))?;
    let mut fields = said.splitn(4, '\t').map(str::trim);
    let (widget, preview, data, socket) = (
        fields.next().unwrap_or_default(),
        fields.next().unwrap_or_default(),
        fields.next().unwrap_or_default(),
        fields.next().unwrap_or_default(),
    );
    let facts = PaneFacts {
        pane: pane.as_str(),
        socket,
        widget,
        preview,
        data,
    };
    let registry = Registry::load(dirs).map_err(|e| (EXIT_FAILED, e.to_string()))?;
    let Some(name) = name else {
        let page = methods::page_of(&registry, &facts).map_err(refusal)?;
        return Ok(render_list(args.json, &page.methods));
    };
    let wanted = Call {
        facts,
        method: name,
        args: args.args.as_deref().unwrap_or("{}"),
        timeout,
    };
    let result = methods::call(dirs, &registry, &wanted);
    if result.is_ok() {
        nudge(tmux, &pane).await;
    }
    Ok(render_call(args.json, result))
}

/// A command ran: tell the pane's preview to look at its files now, as the
/// host's doors do (`preview::nudge_commands`: one empty line, typed only
/// while the pane still previews). Through the verbs' own path for changing
/// tmux, never a raw mutation beside an attached control mode. Best effort.
async fn nudge<T: Tmux>(tmux: &T, pane: &PaneId) {
    if let Err(e) = tmux.mutate(preview::nudge_commands(pane)).await {
        eprintln!("tmuxy: could not nudge the page's preview in {pane}: {e}");
    }
}

/// Why a call did not run, as the exit code and the message.
fn refusal(error: CallError) -> (i32, String) {
    let code = match error {
        CallError::NotAPage(_) => EXIT_TARGET,
        CallError::NoMethod { .. } | CallError::BadArgs(_) => EXIT_USAGE,
        CallError::Failed(_) => EXIT_FAILED,
    };
    (code, error.to_string())
}

fn failure(json: bool, code: i32, message: &str, fields: &[(&str, String)]) -> Rendered {
    if json {
        Rendered {
            code,
            stdout: format!("{}\n", json_failure(code, message, fields)),
            stderr: String::new(),
        }
    } else {
        Rendered {
            code,
            stdout: String::new(),
            stderr: format!("Error: {message}\n"),
        }
    }
}

/// A finished call, or the reason it did not finish. The command's stdout is
/// printed as it is, and its stderr on stderr.
pub(crate) fn render_call(json: bool, result: Result<Ran, CallError>) -> Rendered {
    let ran = match result {
        Ok(ran) => ran,
        Err(error) => {
            let (code, message) = refusal(error);
            return failure(json, code, &message, &[]);
        }
    };
    let cut = if ran.stdout_cut {
        format!(
            "tmuxy: the answer is longer than {} bytes; the rest was dropped\n",
            methods::MAX_STDOUT_BYTES
        )
    } else {
        String::new()
    };
    if ran.status != 0 {
        let message = format!("the method exited with status {}", ran.status);
        let fields = [
            ("status", ran.status.to_string()),
            ("output", cli_json::string(&ran.stdout)),
        ];
        let mut out = failure(json, EXIT_FAILED, &message, &fields);
        if !json {
            out.stdout = ran.stdout;
        }
        out.stderr = format!("{}{cut}{}", ran.stderr, out.stderr);
        return out;
    }
    let stdout = if json {
        let mut fields = vec![("output", cli_json::string(&ran.stdout))];
        if ran.stdout_cut {
            fields.push(("truncated", "true".into()));
        }
        format!("{}\n", json_ok(&fields))
    } else {
        ran.stdout
    };
    Rendered {
        code: 0,
        stdout,
        stderr: format!("{}{cut}", ran.stderr),
    }
}

/// `--list`: one method per line (name, title, arguments), tab-separated; or
/// under `--json` an array.
pub(crate) fn render_list(json: bool, methods: &[&Method]) -> Rendered {
    let stdout = if json {
        let list: Vec<serde_json::Value> = methods
            .iter()
            .map(|m| {
                serde_json::json!({
                    "name": m.name,
                    "title": m.title,
                    "args": m.args.iter().map(|a| serde_json::json!({
                        "name": a.name,
                        "type": a.kind.as_str(),
                        "optional": a.optional,
                    })).collect::<Vec<_>>(),
                })
            })
            .collect();
        format!("{}\n", serde_json::Value::Array(list))
    } else {
        methods
            .iter()
            .map(|m| {
                let args: Vec<String> = m.args.iter().map(|a| a.describe()).collect();
                format!(
                    "{}\t{}\t{}\n",
                    m.name,
                    m.title.as_deref().unwrap_or(""),
                    args.join(", ")
                )
            })
            .collect()
    };
    Rendered {
        code: 0,
        stdout,
        stderr: String::new(),
    }
}

#[cfg(test)]
mod tests;
