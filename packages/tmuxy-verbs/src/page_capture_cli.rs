//! `tmuxy pane capture` on a pane that shows a page (`tmuxy open page.html`):
//! the page's file as written, and under `--json` its fields. The CLI script
//! reads the pane's widget tag and hands a page here; the reader is
//! `tmuxy_core::preview::read_page`, the one the MCP tools use. Exit 0 the
//! page · 1 the pane is no page, or its file cannot be shown · 3 no such
//! pane. Only the tmux server is needed: no client has to be attached.

use std::io::Write;

use tmuxy_core::ask::{self, Tmux};
use tmuxy_core::cli_contract::json_failure;
use tmuxy_core::preview::{self, PageCapture};
use tmuxy_core::PaneId;

use crate::call_cli::Rendered;
use crate::cli_json::{EXIT_FAILED, EXIT_TARGET, EXIT_USAGE};

#[derive(clap::Args, Debug)]
pub struct PageCaptureArgs {
    /// The pane showing the page (a pane id).
    #[arg(long)]
    target: String,
    /// Answer in JSON.
    #[arg(long)]
    json: bool,
}

pub async fn run(args: PageCaptureArgs) {
    let json = args.json;
    let rendered = match go(&ask::Subprocess, &args).await {
        Ok(rendered) => rendered,
        Err((code, message)) => failure(json, code, &message),
    };
    let _ = std::io::stdout().write_all(rendered.stdout.as_bytes());
    let _ = std::io::stderr().write_all(rendered.stderr.as_bytes());
    std::process::exit(rendered.code);
}

async fn go<T: Tmux>(tmux: &T, args: &PageCaptureArgs) -> Result<Rendered, (i32, String)> {
    let pane = PaneId::parse(&args.target)
        .map_err(|_| (EXIT_USAGE, format!("not a pane id: {}", args.target)))?;
    let said = ask::pane_read(tmux, &pane, &preview::pane_facts_format())
        .await
        .map_err(|_| (EXIT_TARGET, format!("no such pane: {pane}")))?;
    let owned = preview::parse_facts(&pane, &said);
    let page = preview::read_page(&owned.facts())
        .map_err(|e| (EXIT_FAILED, e.to_string()))?
        .ok_or_else(|| (EXIT_FAILED, format!("{pane} shows no page")))?;
    Ok(Rendered {
        code: 0,
        stdout: render(args.json, &pane, page),
        stderr: String::new(),
    })
}

/// The file as written, or the terminal capture's JSON (`content`, `format`,
/// `paneId`) with the page's fields after it.
fn render(json: bool, pane: &PaneId, page: PageCapture) -> String {
    if !json {
        return page.text;
    }
    let mut out = serde_json::json!({
        "content": page.text,
        "format": "text",
        "paneId": pane.as_str(),
        "widget": "preview",
        "file": page.file.to_string_lossy(),
        "kind": page.kind,
    });
    if let Some(data_file) = page.data_file {
        out["dataFile"] = data_file.to_string_lossy().into_owned().into();
    }
    if let Some(data) = page.data {
        out["data"] = data;
    }
    if let Some(source) = page.source {
        out["source"] = source.to_string_lossy().into_owned().into();
    }
    format!("{out}\n")
}

fn failure(json: bool, code: i32, message: &str) -> Rendered {
    let (stdout, stderr) = if json {
        (
            format!("{}\n", json_failure(code, message, &[])),
            String::new(),
        )
    } else {
        (String::new(), format!("Error: {message}\n"))
    };
    Rendered {
        code,
        stdout,
        stderr,
    }
}

#[cfg(test)]
mod tests;
