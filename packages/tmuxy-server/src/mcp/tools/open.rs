use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tmuxy_core::argv::{control_line, shell_line, start_dir};
use tmuxy_core::float::{self, Drawer, Float, Spot};
use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::guards::{self, Closing, ClosingPane, Objection};
use tmuxy_core::plugins::manifest::GuardEvent;
use tmuxy_core::tmux_command::NewTab;
use tmuxy_core::{CommandError, PaneId, PaneStateName, TmuxLiteral};

use super::super::tmux::{Pane, Tmux};
use super::super::{ask, Caller};
use super::timeout;
use tmuxy_core::constants::tmux_options::{ASK, CONFIRM_CLOSE};

fn printed_id(output: &str, sigil: char) -> Option<String> {
    output.split_whitespace().find_map(|word| {
        let digits = word.strip_prefix(sigil)?;
        (!digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())).then(|| word.to_string())
    })
}

#[derive(Deserialize, Default, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(in crate::mcp) enum SplitDirection {
    #[default]
    Right,
    Down,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct SplitArgs {
    pane: Option<String>,
    #[serde(default)]
    direction: SplitDirection,
    command: Option<String>,
}

/// A split of `pane`, started in `folder`, its own (`argv::start_dir`).
pub(in crate::mcp) fn split_command(
    pane: &PaneId,
    folder: &str,
    direction: SplitDirection,
    command: Option<&str>,
) -> String {
    let flag = match direction {
        SplitDirection::Right => "-h",
        SplitDirection::Down => "-v",
    };
    let program = command
        .filter(|c| !c.trim().is_empty())
        .map(|c| format!(" -- {}", TmuxLiteral::new(c).for_control_quoted()))
        .unwrap_or_default();
    let cwd = TmuxLiteral::new(&start_dir(folder)).for_control_quoted();
    format!("splitw {flag} -d -t {pane} -c {cwd} -P -F '#{{pane_id}}'{program}")
}

pub(in crate::mcp) async fn pane_split(
    tmux: &Tmux,
    args: SplitArgs,
) -> Result<Value, CommandError> {
    let pane = tmux.pane(args.pane.as_deref()).await?;
    let output = tmux
        .mutate(&split_command(
            &pane.id,
            &pane.cwd,
            args.direction,
            args.command.as_deref(),
        ))
        .await?;
    let id = printed_id(&output, '%').ok_or_else(|| {
        CommandError::tmux(format!("tmux did not say which pane it made: {output:?}"))
    })?;
    Ok(json!({ "paneId": id }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct SendArgs {
    pane: String,
    #[serde(deserialize_with = "typed_keys")]
    keys: Vec<String>,
    timeout_seconds: Option<u64>,
}

/// Keys holding a control character are refused as the arguments are read,
/// before any session or pane is looked up (`ask::check_typed_keys`).
fn typed_keys<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    let keys = Vec::<String>::deserialize(d)?;
    tmuxy_core::ask::check_typed_keys(&keys).map_err(serde::de::Error::custom)?;
    Ok(keys)
}

const SEND_DEFAULT: Duration = Duration::from_secs(120);
pub(in crate::mcp) const SEND_MAX: Duration = Duration::from_secs(600);
const MAX_SEND_BYTES: usize = 64 * 1024;

pub(in crate::mcp) async fn pane_send_keys(
    tmux: &Tmux,
    caller: &Caller,
    args: SendArgs,
) -> Result<Value, CommandError> {
    if args.keys.is_empty() || args.keys.iter().all(String::is_empty) {
        return Err(CommandError::invalid("keys required"));
    }
    if args.keys.iter().map(String::len).sum::<usize>() > MAX_SEND_BYTES {
        return Err(CommandError::invalid(format!(
            "at most {MAX_SEND_BYTES} bytes of keys per send"
        )));
    }
    let pane = tmux.pane(Some(&args.pane)).await?;
    let timeout = timeout(args.timeout_seconds, SEND_DEFAULT, SEND_MAX);
    // Read from disk for this send and no other: an edit holds at once.
    let file =
        tmuxy_core::permissions::Loaded::read(&tmuxy_core::paths::Layout::current().permissions());
    ask::send_keys(
        tmux,
        &pane.id,
        &args.keys,
        caller.display_name(),
        timeout,
        &file,
    )
    .await
}

#[derive(Deserialize, Default, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(in crate::mcp) enum FloatPosition {
    #[default]
    Center,
    Left,
    Right,
    Top,
    Bottom,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub(in crate::mcp) enum Backdrop {
    Dim,
    Blur,
    None,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct FloatArgs {
    pub command: Option<String>,
    #[serde(default)]
    pub position: FloatPosition,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub background: Option<Backdrop>,
}

impl FloatArgs {
    fn drawer(&self) -> Option<Drawer> {
        match self.position {
            FloatPosition::Center => None,
            FloatPosition::Left => Some(Drawer::Left),
            FloatPosition::Right => Some(Drawer::Right),
            FloatPosition::Top => Some(Drawer::Top),
            FloatPosition::Bottom => Some(Drawer::Bottom),
        }
    }

    fn backdrop(&self) -> Option<float::Backdrop> {
        self.background.map(|bg| match bg {
            Backdrop::Dim => float::Backdrop::Dim,
            Backdrop::Blur => float::Backdrop::Blur,
            Backdrop::None => float::Backdrop::None,
        })
    }
}

/// The float (`tmuxy_core::float`, as `tmuxy pane float` makes it), running
/// `program` (a shell line; a shell when absent) in `folder`, the anchor's.
pub(in crate::mcp) fn float_spec(
    anchor: &PaneId,
    folder: &str,
    spot: &Spot,
    args: &FloatArgs,
    program: Option<String>,
) -> Float {
    let drawer = args.drawer();
    let (width, height) = float::default_size(args.width, args.height, drawer, spot.rows);
    Float {
        from_pane: Some(anchor.to_string()),
        cwd: Some(start_dir(folder)),
        command: program,
        at: spot.at(),
        parent_window: Some(spot.window.clone()),
        width,
        height,
        drawer,
        backdrop: args.backdrop(),
        no_header: false,
    }
}

/// The agent's command runs under bash, whatever the user's default shell.
pub(in crate::mcp) async fn pane_float(
    tmux: &Tmux,
    args: FloatArgs,
) -> Result<Value, CommandError> {
    let program = args
        .command
        .as_deref()
        .filter(|c| !c.trim().is_empty())
        .map(|c| shell_line(&["bash", "-c", c]));
    let id = open_float(tmux, &args, program).await?;
    Ok(json!({ "paneId": id }))
}

/// Open a float from the anchor pane, and its pane id.
async fn open_float(
    tmux: &Tmux,
    args: &FloatArgs,
    program: Option<String>,
) -> Result<String, CommandError> {
    let anchor = tmux.anchor().await?;
    let pane_out = tmux
        .read(&control_line(&Spot::pane_read(Some(anchor.id.as_str()))))
        .await?;
    if !Spot::answered_by(&pane_out, anchor.id.as_str()) {
        return Err(CommandError::tmux(format!("{} is gone", anchor.id)));
    }
    let windows = tmux
        .read(&control_line(&Spot::windows_read(&pane_out)))
        .await?;
    let spot = Spot::new(&pane_out, &windows);
    let output = tmux
        .float(&float_spec(&anchor.id, &anchor.cwd, &spot, args, program))
        .await?;
    printed_id(&output, '%')
        .ok_or_else(|| CommandError::tmux(format!("the float did not open: {}", output.trim())))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct TabArgs {
    pub name: Option<String>,
    pub command: Option<String>,
}

/// A tab into the session by name, without selecting it, in `folder`, the
/// anchor's.
pub(in crate::mcp) fn tab_command(
    session: &str,
    anchor: &PaneId,
    folder: &str,
    args: &TabArgs,
) -> String {
    let into = tmuxy_core::session::exact_session_target(session);
    let cwd = start_dir(folder);
    NewTab {
        from: Some(anchor.as_str()),
        into: Some(&into),
        name: args.name.as_deref().filter(|n| !n.trim().is_empty()),
        cwd: Some(&cwd),
        program: args.command.as_deref().filter(|c| !c.trim().is_empty()),
        background: true,
        print_id: true,
        size: None,
    }
    .command_line()
}

pub(in crate::mcp) async fn tab_create(tmux: &Tmux, args: TabArgs) -> Result<Value, CommandError> {
    let anchor = tmux.anchor().await?;
    let output = tmux
        .mutate(&tab_command(tmux.session(), &anchor.id, &anchor.cwd, &args))
        .await?;
    let id = printed_id(&output, '@').ok_or_else(|| {
        CommandError::tmux(format!("tmux did not say which tab it made: {output:?}"))
    })?;
    Ok(json!({ "tabId": id }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct PreviewArgs {
    path: String,
    #[serde(default)]
    position: FloatPosition,
    width: Option<u32>,
    height: Option<u32>,
}

/// What the preview widget renders (`tmuxy-widget-preview`).
const PREVIEW_EXTENSIONS: &[&str] = &["md", "markdown", "html", "htm"];

pub(in crate::mcp) fn preview_path(path: &str) -> Result<std::path::PathBuf, CommandError> {
    let path = std::path::PathBuf::from(path);
    if !path.is_absolute() {
        return Err(CommandError::invalid(
            "the path must be absolute: the server does not share your working directory",
        ));
    }
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !PREVIEW_EXTENSIONS.contains(&extension.as_str()) {
        return Err(CommandError::invalid(
            "only .md, .markdown, .html and .htm files can be previewed",
        ));
    }
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_file() => Ok(path),
        Ok(meta) if meta.file_type().is_symlink() => {
            Err(CommandError::invalid("a symlink cannot be previewed"))
        }
        Ok(_) => Err(CommandError::invalid("not a file")),
        Err(e) => Err(CommandError::invalid(format!(
            "cannot read {}: {e}",
            path.display()
        ))),
    }
}

pub(in crate::mcp) async fn open_preview(
    tmux: &Tmux,
    args: PreviewArgs,
) -> Result<Value, CommandError> {
    let path = preview_path(&args.path)?;
    let float = FloatArgs {
        position: args.position,
        width: args.width,
        height: args.height,
        ..FloatArgs::default()
    };
    let script = Layout::current().scripts().join("tmuxy-widget-preview");
    let program = shell_line(&[
        "bash",
        &script.display().to_string(),
        "--",
        &path.display().to_string(),
    ]);
    let id = open_float(tmux, &float, Some(program)).await?;
    Ok(json!({ "paneId": id }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::mcp) struct KillArgs {
    pane: String,
    /// Close it even while it says it is busy.
    #[serde(default)]
    force: bool,
}

/// Why closing `pane` is refused, or None, while `@tmuxy-confirm-close` is
/// on: it says it is busy (`PaneStateName::BUSY`) or holds a question
/// (`@tmuxy-ask`), as the app asks first (`domain/closeGuard.ts`) and
/// `tmuxy pane kill` refuses (`_guard_close`); or a plugin's `pane.close`
/// guard objects.
pub(in crate::mcp) fn kill_refusal(
    pane: &Pane,
    confirm_close: &str,
    ask: &str,
    objections: &[Objection],
) -> Option<String> {
    if !tmuxy_core::theme::parse_flag(confirm_close, true) {
        return None;
    }
    let busy = match PaneStateName::parse(&pane.state) {
        Some(state) if state.is_busy() => Some(state),
        _ if tmuxy_core::ask::holds_question(ask) => Some(PaneStateName::NeedsInput),
        _ => None,
    };
    let mut reasons = Vec::new();
    if let Some(state) = busy {
        reasons.push(format!(
            "{} ({}) says it is {}: closing it would end it",
            pane.id,
            pane.command,
            state.as_str()
        ));
    }
    if !objections.is_empty() {
        let list: Vec<String> = objections.iter().map(Objection::describe).collect();
        reasons.push(format!(
            "a plugin objects to closing {} ({}): {}",
            pane.id,
            pane.command,
            list.join("; ")
        ));
    }
    (!reasons.is_empty()).then(|| format!("{}. Pass force to close it anyway", reasons.join(". ")))
}

/// What closing `pane` ends, for its plugins' `pane.close` guards.
async fn closing(tmux: &Tmux, pane: &Pane) -> Result<Closing, CommandError> {
    let session = tmux
        .read(&format!(
            "display-message -p -t {} '#{{session_name}}'",
            pane.id
        ))
        .await?;
    Ok(Closing {
        event: GuardEvent::PaneClose,
        pane: pane.id.to_string(),
        tab: pane.tab.clone(),
        session: session.trim().to_string(),
        panes: vec![ClosingPane {
            id: pane.id.to_string(),
            cwd: pane.cwd.clone(),
            command: pane.command.clone(),
        }],
    })
}

pub(in crate::mcp) async fn pane_kill(tmux: &Tmux, args: KillArgs) -> Result<Value, CommandError> {
    let pane = tmux.pane(Some(&args.pane)).await?;
    if !args.force {
        let confirm = tmux
            .read(&format!("show-options -gqv {CONFIRM_CLOSE}"))
            .await?;
        let ask = tmux
            .read(&format!("show-options -pqv -t {} {ASK}", pane.id))
            .await?;
        let objections = if tmuxy_core::theme::parse_flag(&confirm, true) {
            let closing = closing(tmux, &pane).await?;
            tokio::task::spawn_blocking(move || {
                guards::run_guards(&Layout::current(), &closing, guards::GUARD_TIMEOUT)
            })
            .await
            .map_err(|e| CommandError::unavailable(format!("plugin guards could not run: {e}")))?
        } else {
            Vec::new()
        };
        if let Some(reason) = kill_refusal(&pane, &confirm, &ask, &objections) {
            return Err(CommandError::forbidden(reason));
        }
    }
    tmux.mutate(&format!("killp -t {}", pane.id)).await?;
    Ok(json!({ "paneId": pane.id, "killed": true }))
}
