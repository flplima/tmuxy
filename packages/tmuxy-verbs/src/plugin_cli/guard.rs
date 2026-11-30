//! `tmuxy plugin guard <event> <target>`: what `tmuxy pane kill` and
//! `tmuxy tab kill` ask before they close (`cli-close-guard.sh`).

use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::guards::{self, Objection, GUARD_TIMEOUT};
use tmuxy_core::plugins::manifest::GuardEvent;
use tmuxy_core::plugins::PluginError;

use super::{usage, Outcome};

pub(super) fn guard(dirs: &Layout, event: &str, target: &str, json: bool) -> Outcome {
    let event = GuardEvent::parse(event)
        .ok_or_else(|| usage(format!("{event:?}: pane.close or tab.close")))?;
    // Most closes have no guard to ask: answer before reading tmux at all.
    if !guards::installed_for(dirs, event) {
        print!("{}", answer(&[], json));
        std::process::exit(0);
    }
    let closing = guards::describe(event, target)
        .ok_or_else(|| PluginError::NotFound(format!("no pane or tab {target}")))?;
    let objections = guards::run_guards(dirs, &closing, GUARD_TIMEOUT);
    print!("{}", answer(&objections, json));
    std::process::exit(i32::from(!objections.is_empty()));
}

/// What the verb prints: one objection a line, or one JSON object.
pub(super) fn answer(objections: &[Objection], json: bool) -> String {
    if json {
        let value = serde_json::json!({ "ok": objections.is_empty(), "objections": objections });
        return format!("{value}\n");
    }
    objections
        .iter()
        .map(|o| format!("{}\n", o.describe()))
        .collect()
}
