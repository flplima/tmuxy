//! `pane_methods` and `pane_call`: a plugin page's methods, through the same
//! helper as the app's host commands and `tmuxy pane call`
//! (`tmuxy_core::preview`). No question is put to the user: a method is a
//! program they accepted when the plugin was installed
//! (docs/SECURITY-WIDGETS.md).

use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tmuxy_core::plugins::methods::DEFAULT_TIMEOUT;
use tmuxy_core::preview::{self, Request};
use tmuxy_core::CommandError;

use super::super::tmux::Tmux;
use super::timeout;

/// The longest a call may be given.
pub(in crate::mcp) const METHOD_MAX: Duration = Duration::from_secs(600);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct MethodsArgs {
    pane: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct CallArgs {
    pane: String,
    method: String,
    args: Option<Value>,
    timeout_seconds: Option<u64>,
}

pub(in crate::mcp) async fn pane_methods(
    tmux: &Tmux,
    args: MethodsArgs,
) -> Result<Value, CommandError> {
    let pane = tmux.pane(Some(&args.pane)).await?;
    let methods = preview::list(tmux.channel(), tmux.layout(), &pane.id).await?;
    Ok(json!({ "paneId": pane.id, "methods": methods }))
}

pub(in crate::mcp) async fn pane_call(tmux: &Tmux, args: CallArgs) -> Result<Value, CommandError> {
    let text = match args.args {
        None => "{}".to_string(),
        Some(object @ Value::Object(_)) => object.to_string(),
        Some(_) => {
            return Err(CommandError::invalid(
                "args is one JSON object, like {\"name\": \"x\"}",
            ))
        }
    };
    let pane = tmux.pane(Some(&args.pane)).await?;
    let request = Request {
        pane: pane.id.clone(),
        method: args.method,
        args: text,
        timeout: timeout(args.timeout_seconds, DEFAULT_TIMEOUT, METHOD_MAX),
    };
    let ran = preview::call(tmux.channel(), tmux.method_calls(), tmux.layout(), request).await?;
    Ok(json!({
        "paneId": pane.id,
        "status": ran.status,
        "output": ran.stdout,
        "truncated": ran.stdout_cut,
        "stderr": ran.stderr,
    }))
}
