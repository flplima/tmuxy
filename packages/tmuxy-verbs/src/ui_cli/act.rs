//! `tmuxy ui actions`, `context` and `run`: what an item can name, what a
//! `when` reads, and running an action in the attached app.
//!
//! `run` reaches the app the way `tmuxy focus` does: it sets the session's
//! `@tmuxy-focus-request` inside `run-shell`, a subscription reports it to
//! every client of the session, and the client that runs it unsets it. So a
//! tmux key binding can run an action only the app has (the overview, the
//! palette, a sidebar).

use std::collections::BTreeMap;

use serde_json::{Map, Value};
use tmuxy_core::constants::tmux_options::{
    CURSOR_BLINK, FOCUS_REQUEST, NOTIFY, SEND_ASK, SMOOTH_CURSOR, THEME, THEME_MODE, TRANSPARENCY,
    WINDOW_TYPE,
};
use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::registry::Registry;
use tmuxy_core::run_shell;
use tmuxy_core::ui_layout::{self, ActionInfo};

use crate::cli_json::{self, Answer, EXIT_FAILED, EXIT_TARGET, EXIT_USAGE};
use crate::run_cli::fail_to_run;

/// tmuxy's actions, then each installed plugin's that runs here.
pub(crate) fn known_actions(layout: &Layout) -> Vec<ActionInfo> {
    let mut actions = ui_layout::core_actions();
    if let Ok(registry) = Registry::load(layout) {
        for plugin in registry.plugins.iter().filter(|p| p.manifest.runs_here()) {
            for action in plugin.manifest.actions_here() {
                actions.push(ui_layout::plugin_action(
                    &plugin.name,
                    &action.id,
                    &action.title,
                ));
            }
        }
    }
    actions
}

pub(super) fn actions(layout: &Layout, answer: &Answer) {
    let actions = known_actions(layout);
    if answer.is_json() {
        println!("{}", serde_json::to_value(&actions).unwrap_or_default());
        return;
    }
    let width = actions.iter().map(|a| a.id.len()).max().unwrap_or(0);
    for action in &actions {
        let key = action.key.as_deref().unwrap_or("-");
        println!(
            "{:width$}  {}  [{}]  {}",
            action.id, action.title, key, action.source
        );
    }
}

/// The context keys tmux can answer for a pane, and the tmux format of each.
const PANE_KEYS: &[(&str, &str)] = &[
    ("session.name", "#{session_name}"),
    ("pane.command", "#{pane_current_command}"),
    ("pane.path", "#{pane_current_path}"),
    (
        "pane.zoomed",
        "#{?#{&&:#{window_zoomed_flag},#{pane_active}},true,false}",
    ),
    ("tab.active", "#{?window_active,true,false}"),
    ("tab.zoomed", "#{?window_zoomed_flag,true,false}"),
    ("tab.panes", "#{window_panes}"),
    ("tab.name", "#{window_name}"),
];

/// The options `option.<name>` reads, by their tmux name.
const OPTIONS: &[&str] = &[
    THEME,
    THEME_MODE,
    CURSOR_BLINK,
    SMOOTH_CURSOR,
    SEND_ASK,
    TRANSPARENCY,
    NOTIFY,
];

fn platform() -> &'static str {
    match std::env::consts::OS {
        "macos" => "macos",
        "windows" => "windows",
        _ => "linux",
    }
}

/// tmux's answer for `pane`, without the pane id it starts with; `None` when
/// a pane id was asked for and another pane answered: tmux answers a read of
/// a gone pane for its default pane, or for none.
fn answer_of<'a>(pane: Option<&str>, line: &'a str) -> Option<&'a str> {
    let (id, rest) = line.split_once('\t').unwrap_or((line, ""));
    match pane {
        Some(pane) if pane.starts_with('%') && pane != id => None,
        _ => Some(rest),
    }
}

/// Every key and its value; tmux's answer is one tab-separated line, after
/// the id of the pane that answered.
fn context_keys(layout: &Layout, answer: &Answer, pane: Option<&str>) -> BTreeMap<String, String> {
    let float = format!("#{{?#{{==:#{{{WINDOW_TYPE}}},float}},true,false}}");
    let mut names: Vec<String> = PANE_KEYS.iter().map(|(k, _)| k.to_string()).collect();
    let mut formats: Vec<String> = std::iter::once("#{pane_id}")
        .chain(PANE_KEYS.iter().map(|(_, f)| *f))
        .map(str::to_string)
        .collect();
    names.push("pane.float".into());
    formats.push(float);
    for option in OPTIONS {
        names.push(format!("option.{}", option.trim_start_matches("@tmuxy-")));
        formats.push(format!("#{{{option}}}"));
    }
    let mut argv = vec!["display-message".to_string(), "-p".to_string()];
    if let Some(pane) = pane {
        argv.extend(["-t".to_string(), pane.to_string()]);
    }
    argv.push(formats.join("\t"));
    let caller = run_shell::caller_pane();
    let out = match run_shell::tmux_as(layout, caller.as_deref(), &argv) {
        Ok(ran) if ran.status == 0 => ran.out,
        Ok(ran) => answer.exit(EXIT_TARGET, ran.err.trim()),
        Err(e) => fail_to_run(answer, e),
    };
    let Some(line) = answer_of(pane, out.lines().next().unwrap_or_default()) else {
        answer.exit(
            EXIT_TARGET,
            &format!("no such pane: {}", pane.unwrap_or_default()),
        )
    };
    let mut keys: BTreeMap<String, String> = names
        .into_iter()
        .zip(line.split('\t').map(str::to_string))
        .filter(|(_, value)| !value.is_empty())
        .collect();
    keys.insert("platform".into(), platform().into());
    if let Ok(registry) = Registry::load(layout) {
        for plugin in &registry.plugins {
            keys.insert(format!("plugin.{}", plugin.name), "true".into());
        }
    }
    keys
}

pub(super) fn context(layout: &Layout, answer: &Answer, pane: Option<&str>) {
    let keys = context_keys(layout, answer, pane);
    if answer.is_json() {
        println!("{}", serde_json::to_value(&keys).unwrap_or_default());
        return;
    }
    let width = keys.keys().map(String::len).max().unwrap_or(0);
    for (key, value) in &keys {
        println!("{key:width$}  {value}");
    }
}

/// `key=value` as an action's arg: a number or a boolean when it reads as
/// one, else the text.
fn arg(pair: &str) -> Option<(String, Value)> {
    let (key, value) = pair.split_once('=')?;
    if key.is_empty() {
        return None;
    }
    let parsed = match value {
        "true" => Value::Bool(true),
        "false" => Value::Bool(false),
        _ => match (value.parse::<i64>(), value.parse::<f64>()) {
            (Ok(n), _) => Value::from(n),
            (_, Ok(n)) if n.is_finite() => Value::from(n),
            _ => Value::String(value.to_string()),
        },
    };
    Some((key.to_string(), parsed))
}

fn validate_run_action(known: &[ActionInfo], action: &str) -> Result<(), (i32, String)> {
    let Some(found) = known.iter().find(|a| a.id == action) else {
        let ids: Vec<&str> = known.iter().map(|a| a.id.as_str()).collect();
        return Err((EXIT_TARGET, ui_layout::unknown("action", action, &ids)));
    };
    if found.input {
        return Err((EXIT_FAILED, format!("{action} runs from the app only")));
    }
    Ok(())
}

pub(super) fn run(
    layout: &Layout,
    answer: &Answer,
    action: &str,
    pane: Option<&str>,
    pairs: &[String],
) {
    let known = known_actions(layout);
    if let Err((code, message)) = validate_run_action(&known, action) {
        answer.exit(code, &message);
    }
    let mut args = Map::new();
    for pair in pairs {
        match arg(pair) {
            Some((key, value)) => {
                args.insert(key, value);
            }
            None => answer.exit(EXIT_USAGE, &format!("`{pair}` is not key=value")),
        }
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let request = ui_layout::run_request(action, pane, &args, stamp);
    let caller = run_shell::caller_pane();
    let mut argv = vec!["set-option".to_string()];
    if let Some(target) = pane.or(caller.as_deref()) {
        argv.extend(["-t".to_string(), target.to_string()]);
    }
    argv.extend([FOCUS_REQUEST.to_string(), request]);
    match run_shell::tmux_as(layout, caller.as_deref(), &argv) {
        Ok(ran) if ran.status == 0 => answer.done(
            &[("action", cli_json::string(action))],
            &format!("Asked the app to run {action}"),
        ),
        Ok(ran) => answer.exit(EXIT_TARGET, ran.err.trim()),
        Err(e) => fail_to_run(answer, e),
    }
}

#[cfg(test)]
mod tests {
    use super::{answer_of, arg, validate_run_action, EXIT_FAILED, EXIT_TARGET};
    use serde_json::json;
    use tmuxy_core::ui_layout;

    #[test]
    fn an_arg_reads_as_a_number_a_boolean_or_text() {
        assert_eq!(arg("n=3"), Some(("n".into(), json!(3))));
        assert_eq!(arg("on=true"), Some(("on".into(), json!(true))));
        assert_eq!(
            arg("layout=main-vertical"),
            Some(("layout".into(), json!("main-vertical")))
        );
        assert_eq!(arg("x=a=b"), Some(("x".into(), json!("a=b"))));
        assert_eq!(arg("=v"), None);
        assert_eq!(arg("novalue"), None);
    }

    #[test]
    fn a_pane_id_answered_by_another_pane_is_no_answer() {
        assert_eq!(answer_of(Some("%3"), "%3\tzsh\t/tmp"), Some("zsh\t/tmp"));
        assert_eq!(answer_of(Some("%999"), "%0\tzsh\t/tmp"), None);
        assert_eq!(answer_of(Some("%999"), ""), None);
        assert_eq!(answer_of(None, "%0\tzsh"), Some("zsh"));
        assert_eq!(answer_of(Some("main:0.1"), "%4\tvim"), Some("vim"));
    }

    #[test]
    fn input_actions_are_refused_by_ui_run() {
        let actions = ui_layout::core_actions();
        for id in [
            "core.send-ask.toggle",
            "core.pane.paste",
            "core.pane.clear",
            "core.preview.close",
        ] {
            let err = validate_run_action(&actions, id).unwrap_err();
            assert_eq!(err.0, EXIT_FAILED, "{id}: {err:?}");
            assert_eq!(err.1, format!("{id} runs from the app only"));
        }
        assert_eq!(
            validate_run_action(&actions, "core.overview.toggle"),
            Ok(())
        );
        let unknown = validate_run_action(&actions, "core.overview.toggel").unwrap_err();
        assert_eq!(unknown.0, EXIT_TARGET);
        assert!(unknown.1.contains("core.overview.toggle"), "{}", unknown.1);
    }
}
