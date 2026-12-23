//! `GET /llms.txt`: how an agent uses the server that answered it, in the
//! llmstxt.org shape (an H1, a `>` summary, then sections). Every list in it
//! comes from a source that cannot drift: the tools from the list `tools/list`
//! answers, the commands from `docs/CLI.md`, which CI regenerates from
//! `--help`. It names nothing about the machine.

use axum::http::header;
use axum::response::IntoResponse;
use std::fmt::Write;

#[cfg(test)]
mod tests;

/// Generated from every command's `--help` (`bin/ci/cli-reference.mjs`).
const CLI_REFERENCE: &str = include_str!("../../../docs/CLI.md");

const VERSION: &str = env!("CARGO_PKG_VERSION");

pub async fn llms_handler() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        render(),
    )
}

/// The `Commands:` block of the top-level `tmuxy --help`, as name and summary.
fn cli_commands() -> Vec<(&'static str, &'static str)> {
    let top_level = CLI_REFERENCE
        .split_once("## `tmuxy`\n")
        .map_or("", |(_, rest)| rest);
    top_level
        .lines()
        .skip_while(|line| line.trim() != "Commands:")
        .skip(1)
        .take_while(|line| !line.trim().is_empty())
        .filter_map(|line| line.trim().split_once(char::is_whitespace))
        .map(|(name, summary)| (name, summary.trim()))
        .collect()
}

fn render() -> String {
    let mut out = format!(
        "# tmuxy {VERSION}\n\n\
         > tmuxy shows a tmux session in a browser or desktop window. This server is tmuxy \
         {VERSION}; an agent reads and drives its sessions through the MCP endpoint below, or \
         with the `tmuxy` CLI from inside one of its panes.\n\n"
    );
    render_mcp(&mut out);
    render_cli(&mut out);
    out.push_str(
        "## Rules\n\n\
         - Change the session through the MCP tools or the `tmuxy` CLI, never a raw `tmux` \
         command: tmux can crash when another client mutates it beside tmuxy's control-mode \
         connection. `tmuxy run` sends the tmux commands that are safe to send.\n\
         - Typing into another pane (`pane_send_keys`, `tmuxy pane send -t`) may ask the user \
         in that pane first, and waits for the answer: on a no or a timeout nothing is sent.\n\
         - A pane that is working or waiting on the user is not closed without `force`.\n\n",
    );
    let _ = write!(
        out,
        "## Docs\n\n\
         - [Docs index](https://tmuxy.sh/llms.txt): every page and doc of tmuxy. It follows the \
         main branch, so it can describe features newer than this server ({VERSION}).\n"
    );
    out
}

fn render_mcp(out: &mut String) {
    let _ = write!(
        out,
        "## MCP\n\n\
         - `POST /mcp` on this server: MCP over Streamable HTTP, one JSON-RPC message per \
         request, behind the same auth as this file.\n\
         - `/mcp?read-only`: only the tools marked read-only below are listed or callable.\n\
         - `/mcp?session=<name>`: the tmux session to drive (default `{}`). A session that does \
         not exist is never created.\n\n\
         Tools, as `tools/list` answers them:\n\n",
        tmuxy_core::DEFAULT_SESSION_NAME
    );
    for tool in crate::mcp::listed_tools() {
        let name = tool["name"].as_str().unwrap_or_default();
        let description = tool["description"].as_str().unwrap_or_default();
        let mark = if tool["annotations"]["readOnlyHint"] == true {
            " (read-only)"
        } else {
            ""
        };
        let _ = writeln!(out, "- `{name}`{mark}: {description}");
    }
    out.push('\n');
}

fn render_cli(out: &mut String) {
    out.push_str(
        "## CLI\n\n\
         Inside a tmuxy pane. `tmuxy <command> --help` gives each one's flags, and `tmuxy skill` \
         the agent guide and safety rules.\n\n",
    );
    for (name, summary) in cli_commands() {
        let _ = writeln!(out, "- `tmuxy {name}`: {summary}");
    }
    out.push('\n');
}
