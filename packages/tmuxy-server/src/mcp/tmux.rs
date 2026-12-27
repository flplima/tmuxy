//! Reads go through `route_query` and mutations through `route_command`
//! (`command_router`), on the monitor's own channel — the same policy and the
//! same path as a browser's commands. A value written into a command line is
//! always a checked id or `tmux_quote`d.

use serde::Serialize;
use std::sync::Arc;
use tmuxy_core::command_router::Route;
use tmuxy_core::constants::tmux_formats::APP_PANE_TITLE;
use tmuxy_core::constants::tmux_options::{
    PANE_PREVIEW, PANE_PREVIEW_SOURCE, PANE_STATE, PANE_WIDGET,
};
use tmuxy_core::control_mode::MonitorCommandSender;
use tmuxy_core::float::Float;
use tmuxy_core::paths::Layout;
use tmuxy_core::session::SessionName;
use tmuxy_core::{tmux_quote, CommandError, PaneId, WindowType};

use crate::state::AppState;

#[derive(Clone)]
pub(super) struct Tmux {
    state: Arc<AppState>,
    session: SessionName,
    tx: MonitorCommandSender,
    /// Where the plugins are installed.
    layout: Layout,
}

impl Tmux {
    pub(super) async fn attach(
        state: &Arc<AppState>,
        session: &SessionName,
    ) -> Result<Self, CommandError> {
        let tx = crate::sse::monitor_for_agent(state, session).await?;
        Ok(Self {
            state: Arc::clone(state),
            session: session.clone(),
            tx,
            layout: Layout::current(),
        })
    }

    #[cfg(test)]
    pub(super) fn with_channel(
        state: &Arc<AppState>,
        session: &SessionName,
        tx: MonitorCommandSender,
    ) -> Self {
        Self {
            state: Arc::clone(state),
            session: session.clone(),
            tx,
            layout: Layout::current(),
        }
    }

    #[cfg(test)]
    pub(super) fn with_layout(mut self, layout: Layout) -> Self {
        self.layout = layout;
        self
    }

    pub(super) fn session(&self) -> &SessionName {
        &self.session
    }

    pub(super) async fn keep_alive(&self) {
        crate::sse::hold_for_agent(&self.state, &self.session).await;
    }

    pub(super) async fn viewers(&self) -> usize {
        self.state
            .sessions
            .read()
            .await
            .get(self.session.as_str())
            .map_or(0, |conns| conns.connections.len())
    }

    /// The monitor's channel, for what talks to tmux in band by itself.
    pub(super) fn channel(&self) -> &MonitorCommandSender {
        &self.tx
    }

    pub(super) fn layout(&self) -> Layout {
        self.layout.clone()
    }

    /// The page-method calls in flight, per pane.
    pub(super) fn method_calls(&self) -> &tmuxy_core::preview::CallSlots {
        &self.state.method_calls
    }

    pub(super) async fn read(&self, command: &str) -> Result<String, CommandError> {
        match tmuxy_core::command_router::route_query(command) {
            Route::Blocked(reason) => Err(CommandError::forbidden(reason)),
            Route::ControlMode(command) => {
                tmuxy_core::control_mode::query(&self.tx, &command).await
            }
        }
    }

    pub(super) async fn mutate(&self, command: &str) -> Result<String, CommandError> {
        let size = crate::sse::new_window_client_size(&self.state, &self.session).await;
        tmuxy_core::host::run_with_output(&self.tx, command, size).await
    }

    /// A float the endpoint built: its list skips the client router
    /// (`host::run_float`).
    pub(super) async fn float(&self, float: &Float) -> Result<String, CommandError> {
        tmuxy_core::host::run_float(&self.tx, float).await
    }

    pub(super) fn session_target(&self) -> String {
        tmux_quote(&tmuxy_core::session::exact_session_target(&self.session))
    }

    /// Every pane of the session, tabs, floats and sidebars alike.
    pub(super) async fn panes(&self) -> Result<Vec<Pane>, CommandError> {
        let listing = self
            .read(&format!(
                "list-panes -s -t {} -F {}",
                self.session_target(),
                tmux_quote(&pane_format())
            ))
            .await?;
        Ok(parse_panes(&listing))
    }

    /// The session's tabs: its windows, without the floats and sidebars.
    pub(super) async fn tabs(&self) -> Result<Vec<Tab>, CommandError> {
        let listing = self
            .read(&format!(
                "list-windows -t {} -F {}",
                self.session_target(),
                tmux_quote(TAB_FORMAT)
            ))
            .await?;
        Ok(parse_tabs(&listing))
    }

    /// The pane `target` names in this session — an id, a label or a title —
    /// or the one the user has focused when it names none.
    pub(super) async fn pane(&self, target: Option<&str>) -> Result<Pane, CommandError> {
        resolve_pane(self.panes().await?, target)
    }

    /// The pane a new tab or float opens from: the focused one, unless that
    /// is in a float or a sidebar, and then a pane of a tab — `float-create`
    /// run from a float reuses the float instead of opening one.
    pub(super) async fn anchor(&self) -> Result<Pane, CommandError> {
        let panes: Vec<Pane> = self
            .panes()
            .await?
            .into_iter()
            .filter(|p| p.kind == PaneKind::Tab)
            .collect();
        resolve_pane(panes, None)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum PaneKind {
    Tab,
    Float,
    Sidebar,
    /// A pane in a `hidden` window: running, but drawn only by a mirror.
    Hidden,
}

impl PaneKind {
    /// From the window's `@tmuxy-window-type` (docs/TMUX-TAGS.md).
    fn from_window_type(window_type: &str) -> Self {
        match WindowType::parse(window_type) {
            Some(WindowType::Float) => Self::Float,
            Some(WindowType::SidebarLeft | WindowType::SidebarRight) => Self::Sidebar,
            Some(WindowType::Hidden) => Self::Hidden,
            Some(WindowType::Tab) | None => Self::Tab,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Pane {
    pub id: PaneId,
    /// The window it is in: a tab's id, or a float's own window.
    pub tab: String,
    pub kind: PaneKind,
    pub width: u32,
    pub height: u32,
    pub command: String,
    /// The pane the user has focused: the active pane of the current window.
    pub active: bool,
    pub title: String,
    /// `@tmuxy-label` (`tmuxy pane run --label`).
    pub label: String,
    /// What the pane says it is doing (`@tmuxy-pane-state`); empty when unset.
    pub state: String,
    /// The pane's current folder.
    pub cwd: String,
    /// The tag of the widget the pane runs (`@tmuxy-pane-widget`); a
    /// terminal has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widget: Option<String>,
    /// The absolute path of the page the pane shows; only a page has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// The absolute path of the file a plugin's opener opened in the page.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub(super) struct Tab {
    pub id: String,
    pub index: i64,
    pub name: String,
    pub panes: u32,
    pub active: bool,
}

/// The fields `parse_panes` reads, tab-separated, as `tmuxy pane list --json`
/// reads them. The folder goes last, so a tab in it stays in it: a client
/// compares it with a path, where every character counts. The page's file
/// and the opened file come before it, so a tab in any of the three paths is
/// told apart by where the next, an absolute path, starts (see [`split_row`]).
fn pane_format() -> String {
    format!(
        "#{{pane_id}}\t#{{window_id}}\t#{{pane_width}}\t#{{pane_height}}\t\
         #{{&&:#{{pane_active}},#{{window_active}}}}\t#{{@tmuxy-window-type}}\t\
         #{{{PANE_STATE}}}\t#{{pane_current_command}}\t#{{@tmuxy-label}}\t{APP_PANE_TITLE}\t\
         #{{{PANE_WIDGET}}}\t#{{{PANE_PREVIEW}}}\t#{{{PANE_PREVIEW_SOURCE}}}\t#{{pane_current_path}}"
    )
}

const TAB_FORMAT: &str = "#{window_id}\t#{window_index}\t#{window_active}\t#{window_panes}\t\
                          #{@tmuxy-window-type}\t#{window_name}";

/// The fields of a row: the ones before the page's file, the file, the file
/// a plugin's opener opened, and the folder. A row with more fields than the
/// format has holds a tab in one of the three paths: the folder starts at the
/// last field from there on that begins with `/`, an empty field right
/// before it is a pane with no source, and otherwise the source starts at
/// the last field before the folder that begins with `/`. What that cannot
/// tell apart is a tab followed by `/` inside the opened file's path (the
/// rest reads as the page's file) and an opened file's path ending in a tab.
fn split_row(line: &str) -> Option<Row<'_>> {
    const FIXED: usize = 11;
    let f: Vec<&str> = line.split('\t').collect();
    if f.len() <= FIXED + 2 {
        return None;
    }
    let fixed = f[..FIXED].to_vec();
    if f.len() == FIXED + 3 {
        return Some(Row {
            fixed,
            file: f[FIXED].to_string(),
            source: f[FIXED + 1].to_string(),
            cwd: f[FIXED + 2].to_string(),
        });
    }
    let cwd_at = (FIXED + 2..f.len())
        .rev()
        .find(|&i| f[i].starts_with('/'))
        .unwrap_or(FIXED + 2);
    let (file_end, source) = if f[cwd_at - 1].is_empty() {
        (cwd_at - 1, String::new())
    } else {
        match (FIXED + 1..cwd_at).rev().find(|&i| f[i].starts_with('/')) {
            Some(at) => (at, f[at..cwd_at].join("\t")),
            None => (cwd_at, String::new()),
        }
    };
    Some(Row {
        fixed,
        file: f[FIXED..file_end].join("\t"),
        source,
        cwd: f[cwd_at..].join("\t"),
    })
}

/// A listing row, taken apart by [`split_row`].
struct Row<'a> {
    fixed: Vec<&'a str>,
    file: String,
    source: String,
    cwd: String,
}

/// The opened file a row names: only an absolute path is one.
fn page_source(source: &str) -> Option<String> {
    source.starts_with('/').then(|| source.to_string())
}

pub(super) fn parse_panes(listing: &str) -> Vec<Pane> {
    listing
        .lines()
        .filter_map(|line| {
            let Row {
                fixed: f,
                file: preview,
                source,
                cwd,
            } = split_row(line)?;
            let [id, tab, width, height, active, window_type, state, command, label, title, widget] =
                f[..]
            else {
                return None;
            };
            let page = tmuxy_core::preview::page_file(widget, &preview);
            Some(Pane {
                id: PaneId::parse(id).ok()?,
                tab: tab.to_string(),
                kind: PaneKind::from_window_type(window_type),
                width: width.parse().ok()?,
                height: height.parse().ok()?,
                command: command.to_string(),
                active: active == "1",
                title: title.to_string(),
                label: label.to_string(),
                state: state.to_string(),
                cwd,
                widget: (!widget.is_empty()).then(|| widget.to_string()),
                source: page.as_ref().and(page_source(&source)),
                file: page.map(|file| file.to_string_lossy().into_owned()),
            })
        })
        .collect()
}

pub(super) fn parse_tabs(listing: &str) -> Vec<Tab> {
    listing
        .lines()
        .filter_map(|line| {
            let f: Vec<&str> = line.splitn(6, '\t').collect();
            let [id, index, active, panes, window_type, name] = f[..] else {
                return None;
            };
            (PaneKind::from_window_type(window_type) == PaneKind::Tab).then(|| Tab {
                id: id.to_string(),
                index: index.parse().unwrap_or_default(),
                name: name.to_string(),
                panes: panes.parse().unwrap_or_default(),
                active: active == "1",
            })
        })
        .collect()
}

/// The pane a target names among `panes`: a pane id, else a label, else a
/// title — one pane, or an error saying why not. No target is the focused
/// pane.
pub(super) fn resolve_pane(panes: Vec<Pane>, target: Option<&str>) -> Result<Pane, CommandError> {
    let Some(target) = target.map(str::trim).filter(|t| !t.is_empty()) else {
        let mut panes = panes;
        let focused = panes.iter().position(|p| p.active).unwrap_or(0);
        return if panes.is_empty() {
            Err(CommandError::invalid("the session has no panes"))
        } else {
            Ok(panes.swap_remove(focused))
        };
    };
    if let Ok(id) = PaneId::parse(target) {
        return panes
            .into_iter()
            .find(|p| p.id == id)
            .ok_or_else(|| CommandError::invalid(format!("no pane {target} in this session")));
    }
    let by = |matches: &dyn Fn(&Pane) -> bool| -> Vec<Pane> {
        panes.iter().filter(|p| matches(p)).cloned().collect()
    };
    let mut found = by(&|p| p.label == target);
    if found.is_empty() {
        found = by(&|p| p.title == target);
    }
    match found.len() {
        1 => Ok(found.remove(0)),
        0 => Err(CommandError::invalid(format!(
            "no pane labelled or titled {target:?}; pane_list shows them"
        ))),
        n => Err(CommandError::invalid(format!(
            "{n} panes are called {target:?}; name one by its id"
        ))),
    }
}
