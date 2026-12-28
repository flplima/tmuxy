use super::*;
use crate::{PaneId, TmuxWindow, WindowId, WindowType};

pub struct WindowState {
    pub id: WindowId,
    pub index: u32,
    pub name: String,
    pub active: bool,
    pub layout: String,
    /// The layout's shape, parsed from `layout` when it changes.
    pub pane_tree: Option<crate::layout::PaneTree>,

    /// Window type sourced from @tmuxy-window-type. `None` = untagged, which
    /// surfaces as a tab.
    pub window_type: Option<WindowType>,
    /// `@tmuxy-sidebar-cols` — a user-dragged width for a sidebar column.
    pub sidebar_cols: Option<u32>,
    /// `@tmuxy-sidebar-hidden` — the user closed this sidebar column; its
    /// pane stays alive but no client draws it.
    pub sidebar_hidden: bool,
    /// `@tmuxy-sidebar-panel`: the panel a sidebar column shows.
    pub sidebar_panel: Option<String>,
    /// `@tmuxy-float-minimized` — the user minimized this float to the queue.
    pub float_minimized: bool,
    /// Rows the dock's pane is sized to (@tmuxy-sidebar-rows); None = the viewport's.
    pub sidebar_rows: Option<u32>,
    /// Only the active pane's first-level row is expanded (@tmuxy-collapsible).
    pub collapsible: bool,
    /// `@tmuxy-layout`, its plugin installed or not.
    pub layout_tag: Option<String>,
    /// `@tmuxy-tab-state`'s words.
    pub tab_state: crate::tab_state::TabState,
    /// What keeps this window's panes in shape, named by those two tags.
    pub arrangement: Option<std::sync::Arc<dyn crate::layout::Arrangement>>,

    /// Parent window ID for float / backdrop (@tmuxy-float-parent).
    pub float_parent: Option<WindowId>,

    /// Float width in chars (from @tmuxy-float-width).
    pub float_width: Option<u32>,

    /// Float height in chars (from @tmuxy-float-height).
    pub float_height: Option<u32>,

    /// Drawer-style float direction (@tmuxy-float-drawer).
    pub float_drawer: Option<String>,

    /// Float backdrop style (@tmuxy-float-bg).
    pub float_bg: Option<String>,

    /// True if float hides its header chrome (@tmuxy-float-noheader = 1).
    pub float_noheader: bool,

    /// From `%window-pane-changed` and list-panes' `pane_active`.
    pub active_pane_id: Option<PaneId>,

    /// From the `Z` layout flag and list-windows.
    pub zoomed: bool,

    /// A `list-windows` row has described it. A window known only from
    /// `%window-add` or `%window-renamed`, which carry no tags, is not yet
    /// known to be a tab, a float or a sidebar: the re-list behind every add
    /// says which. Until it has, the window is neither set up nor sized as
    /// any of them (`window_ids_by_sizing`, `WindowSetup`), and no client is
    /// shown it unless it is the session's current window (`to_tmux_state`).
    pub listed: bool,
}

impl WindowState {
    /// A window a `list-windows` row describes. `index` is positional,
    /// independent of the number in the id: a window known only from
    /// `%window-add` gets a provisional one (`next_window_index`) until
    /// list-windows reports it.
    pub fn new(id: WindowId, index: u32) -> Self {
        Self {
            index,
            id,
            name: String::new(),
            active: false,
            layout: String::new(),
            pane_tree: None,
            window_type: None,
            sidebar_cols: None,
            sidebar_hidden: false,
            sidebar_panel: None,
            float_minimized: false,
            sidebar_rows: None,
            collapsible: false,
            layout_tag: None,
            tab_state: Default::default(),
            arrangement: None,
            float_parent: None,
            float_width: None,
            float_height: None,
            float_drawer: None,
            float_bg: None,
            float_noheader: false,
            active_pane_id: None,
            zoomed: false,
            listed: true,
        }
    }

    /// A window a notification announced: shown once list-windows has told
    /// what it is.
    pub fn announced(id: WindowId, index: u32) -> Self {
        Self {
            listed: false,
            ..Self::new(id, index)
        }
    }

    pub fn to_tmux_window(&self) -> TmuxWindow {
        TmuxWindow {
            id: self.id.clone(),
            index: self.index,
            name: self.name.clone(),
            active: self.active,
            // Tabs carry no `@tmuxy-window-type`: an untagged window (a plain
            // `tmux neww` one included) is a tab.
            window_type: Some(self.window_type.unwrap_or(WindowType::Tab)),
            float_parent: self.float_parent.clone(),
            float_width: self.float_width,
            float_height: self.float_height,
            float_drawer: self.float_drawer.clone(),
            float_bg: self.float_bg.clone(),
            float_noheader: self.float_noheader,
            float_minimized: self.float_minimized,
            sidebar_cols: self.sidebar_cols,
            sidebar_hidden: self.sidebar_hidden,
            sidebar_panel: self.sidebar_panel.clone(),
            collapsible: self.collapsible,
            zoomed: self.zoomed,
            active_pane_id: self.active_pane_id.clone(),
            pane_tree: self.pane_tree.clone(),
            drawing: None,
            layout_name: self.layout_tag.clone(),
            tab_state: self.tab_state.clone(),
        }
    }
}

pub(super) struct LayoutPane {
    pub(super) id: PaneId,
    pub(super) index: u32,
    pub(super) x: u32,
    pub(super) y: u32,
    pub(super) width: u32,
    pub(super) height: u32,
}

/// The leaves of a tmux layout string, in order; positions are relative to
/// the window origin. A layout that does not parse yields no panes.
pub(super) fn parse_layout_panes(layout: &str) -> Vec<LayoutPane> {
    fn leaves(node: &crate::layout::Node, out: &mut Vec<LayoutPane>) {
        match node {
            crate::layout::Node::Leaf { w, h, x, y, pane } => out.push(LayoutPane {
                id: PaneId::from_number(*pane),
                index: *pane,
                x: *x,
                y: *y,
                width: *w,
                height: *h,
            }),
            crate::layout::Node::Split { children, .. } => {
                for child in children {
                    leaves(child, out);
                }
            }
        }
    }
    let mut panes = Vec::new();
    if let Some(root) = crate::layout::parse(layout) {
        leaves(&root, &mut panes);
    }
    panes
}

impl StateAggregator {
    /// Registers captures as in flight and returns the panes not already
    /// pending. The caller must send `markers().capture_command(..)` for each:
    /// replies are routed by their markers.
    pub fn queue_captures(&mut self, pane_ids: &[PaneId]) -> Vec<PaneId> {
        let mut queued = Vec::new();
        for pane_id in pane_ids {
            if self.pending_captures.contains(pane_id) {
                // The change behind this request was reported before the
                // pending capture's answer, so tmux made it before it ran
                // that capture: tmux runs a client's commands in the order
                // sent and writes their output and its notifications in the
                // order they happen. The capture on its way shows it.
                continue;
            }
            debug!(pane = %pane_id, "capture requested");
            self.pending_captures.push_back(pane_id.clone());
            queued.push(pane_id.clone());
        }
        queued
    }

    /// The batch that refreshes `pane_ids`: `list-panes` and the stash, then
    /// a capture of each pane not already being captured (M3). A pane in copy
    /// mode scrolled back is captured over the rows it shows.
    pub fn pane_refresh_commands(&mut self, pane_ids: &[PaneId]) -> Vec<String> {
        let queued = self.queue_captures(pane_ids);
        let mut commands = self.markers.pane_refresh_commands(&[]);
        commands.extend(queued.iter().map(|pane_id| self.capture_of(pane_id)));
        commands
    }

    /// The capture of what `pane_id` shows: a pane in copy mode scrolled back
    /// over the rows it shows.
    fn capture_of(&self, pane_id: &PaneId) -> String {
        let scrolled = self
            .panes
            .get(pane_id)
            .filter(|p| p.in_mode && p.scroll_position > 0);
        match scrolled {
            Some(p) => {
                let end = -i64::from(p.scroll_position);
                let start = end - i64::from(p.height) + 1;
                self.markers.capture_command_range(pane_id, start, end)
            }
            None => self.markers.capture_command(pane_id),
        }
    }

    /// The line that resumes a pane tmux paused (`pause-after`) and reads it
    /// again. tmux dropped what it held for this client while the pane was
    /// paused, and the stream restarts from the pane's output at the resume;
    /// one list, so tmux reads no output between the two. Always sent: a
    /// capture already on its way ran before the resume.
    pub(super) fn resume_command(&mut self, pane_id: &PaneId) -> String {
        self.pending_captures.push_back(pane_id.clone());
        format!(
            "refresh-client -A '{pane_id}:continue' ; {}",
            self.capture_of(pane_id)
        )
    }

    /// The copy-mode poll: every pane in copy mode refreshed, so its cursor
    /// and the rows it is scrolled to follow the keys at once.
    pub fn copy_mode_poll_commands(&mut self) -> Vec<String> {
        let panes: Vec<PaneId> = self
            .panes
            .values()
            .filter(|p| p.in_mode && p.window_id.is_some())
            .map(|p| p.id.clone())
            .collect();
        self.pane_refresh_commands(&panes)
    }

    /// A gone pane's capture reply is discarded on arrival, and its entry
    /// would hold `initial_state_ready` back forever.
    pub(super) fn prune_capture_bookkeeping(&mut self) {
        self.pending_captures
            .retain(|id| self.panes.contains_key(id));
        self.panes_awaiting_capture
            .retain(|id| self.panes.contains_key(id));
    }

    pub fn window_ids(&self) -> Vec<WindowId> {
        self.windows.keys().cloned().collect()
    }

    /// Windows split by how the client-size pass sizes them: `(viewport,
    /// sidebars, floats)`. A tab takes the whole viewport; each sidebar takes
    /// its own column, so it comes with that width; a float takes the grid
    /// its size tags name, the one the UI draws it at, and one that names no
    /// size is sized like a tab. A window no `list-windows` row has
    /// described yet is in none of them: sized as a tab on `%window-add`, a
    /// new float was the whole viewport's size until its tags were read, and
    /// a program started in it could read that size. A hidden window is in
    /// none of them either: it keeps the size whoever made it gave it.
    pub fn window_ids_by_sizing(&self) -> (Vec<WindowId>, Vec<SidebarSizing>, Vec<FloatSizing>) {
        let mut viewport = Vec::new();
        let mut sidebars = Vec::new();
        let mut floats = Vec::new();
        let sized = |w: &&WindowState| w.listed && w.window_type != Some(WindowType::Hidden);
        for w in self.windows.values().filter(sized) {
            let sidebar_cols = w
                .window_type
                .and_then(|t| crate::constants::sidebar_dock::cols(t, w.sidebar_cols));
            if let Some(cols) = sidebar_cols {
                sidebars.push((w.id.clone(), cols, w.sidebar_rows));
                continue;
            }
            let grid = match w.window_type {
                Some(WindowType::Float) => crate::constants::float_grid::size(
                    w.float_width,
                    w.float_height,
                    w.float_drawer.as_deref(),
                ),
                _ => (None, None),
            };
            match grid {
                (None, None) => viewport.push(w.id.clone()),
                (cols, rows) => floats.push((w.id.clone(), cols, rows)),
            }
        }
        (viewport, sidebars, floats)
    }

    /// The grid tmux REPORTS for a window: one past the furthest pane edge,
    /// the same extent the frontend computes in `gridExtent`.
    ///
    /// This is what a resize has to be judged against. `resizew` is fire and
    /// forget over the control connection, and a window still settling (or a
    /// batch racing a `%window-add`) can drop one — so the size a command
    /// ASKED for is not evidence the window has it. `None` when no pane of
    /// that window has been seen yet, which is not the same as "zero".
    pub fn window_extent(&self, window_id: &WindowId) -> Option<(u32, u32)> {
        let mut extent: Option<(u32, u32)> = None;
        for p in self.panes.values() {
            if !p.in_window(window_id) {
                continue;
            }
            let (cols, rows) = extent.unwrap_or((0, 0));
            extent = Some((cols.max(p.x + p.width), rows.max(p.y + p.height)));
        }
        extent
    }

    /// See `tmux_options::FOCUS_REQUEST`.
    pub fn focus_request(&self) -> Option<&str> {
        self.focus_request.as_deref()
    }

    /// Provisional index for a window known only from `%window-add` or
    /// `%window-renamed`, which carry only the id. tmux allocates ids
    /// monotonically and indices by position, so an index read out of the id
    /// is wrong once they diverge. A new window is almost always appended, so
    /// max+1 is right at once; list-windows corrects an insert in the middle.
    pub(super) fn next_window_index(&self) -> u32 {
        self.windows
            .values()
            .map(|w| w.index)
            .max()
            .map_or(0, |m| m + 1)
    }

    /// Sets up every window of the attached session, once per window and
    /// again only when what it is changes: a window known only from
    /// `%window-add` that `list-windows` then describes, or one listed
    /// untagged that turns out to be a sidebar or a float.
    pub fn window_setup_commands(&mut self) -> Vec<String> {
        let mut cmds = Vec::new();
        let mut border_rows = Vec::new();
        for (id, window) in &self.windows {
            let now = WindowSetup::of(window);
            let before = self.window_setup.insert(id.clone(), now);
            if let Some(top) = now.border_top().filter(|_| before != Some(now)) {
                border_rows.push((id.clone(), top));
            }
            cmds.extend(window_setup(id, before, now));
        }
        for (id, top) in border_rows {
            self.border_row_set(&id, top);
        }
        cmds
    }

    pub fn has_pane_in_copy_mode(&self) -> bool {
        self.panes.values().any(|p| p.in_mode)
    }

    /// One control-mode event in, the effects the host runs in order out
    /// (`SideEffect`).
    pub fn step(&mut self, event: ControlModeEvent) -> StepResult {
        self.step_at(event, Instant::now())
    }

    /// Decoded image bytes for a pane placement (PNG/etc.), for hosts that serve
    /// image bytes themselves (the native server uses `/api/images`; the wasm
    /// host resolves via `window.__tmuxyImageSrc`). Returns `(data, mime_type)`.
    pub fn image_data(&self, pane_id: &PaneId, image_id: u32) -> Option<(Vec<u8>, String)> {
        self.panes
            .get(pane_id)
            .and_then(|p| p.image_store.get(&image_id))
            .map(|img| (img.data.clone(), img.mime_type.clone()))
    }
}

/// What a window is set up as (`window_setup`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum WindowSetup {
    /// Seen (`%window-add`) and not yet described by `list-windows`: it is
    /// told to stop sizing itself, and given no border row either way. The
    /// add says nothing of what the window is, and a float given a tab's
    /// row and a tab's size for that beat had its program told both.
    Unlisted,
    /// A tab: its pane headers are drawn on tmux's border row.
    Tab,
    /// A docked sidebar column: headerless.
    Sidebar,
    /// A float: the UI draws its header above the pane, so its window has
    /// no border row either.
    Float,
    /// A hidden window: drawn by no one, so its panes are their whole
    /// window, and a mirror draws all of its pane's rows.
    Hidden,
}

impl WindowSetup {
    /// Whether `window_setup` gives the window `pane-border-status top`;
    /// `None` when it leaves the option alone.
    fn border_top(self) -> Option<bool> {
        match self {
            WindowSetup::Unlisted => None,
            WindowSetup::Tab => Some(true),
            WindowSetup::Sidebar | WindowSetup::Float | WindowSetup::Hidden => Some(false),
        }
    }

    fn of(window: &WindowState) -> Self {
        if !window.listed {
            return WindowSetup::Unlisted;
        }
        match window.window_type {
            None | Some(WindowType::Tab) => WindowSetup::Tab,
            Some(WindowType::SidebarLeft | WindowType::SidebarRight) => WindowSetup::Sidebar,
            Some(WindowType::Float) => WindowSetup::Float,
            Some(WindowType::Hidden) => WindowSetup::Hidden,
        }
    }
}

/// The window options tmux needs set on `id`, now that it is `now` and was
/// `before` (`None`: never set up on this connection).
///
/// Every one is a WINDOW option, so it is set on the window itself: a `set`
/// without a target reaches only the current window, and a global one
/// (`-g`) would reach every session on the server and is what
/// docs/TMUX-CONFIG.md records crashing tmux 3.5a under control mode.
fn window_setup(id: &WindowId, before: Option<WindowSetup>, now: WindowSetup) -> Vec<String> {
    let mut cmds = Vec::new();
    if before.is_none() {
        // tmuxy sizes every window itself (`MonitorCore::set_client_size`). Under
        // tmux's default `window-size latest`, tmux sizes the window to the
        // latest attached client and undoes the `resizew`: the control-mode
        // PTY is 200x50, which is exactly the grid a phone-width client was
        // left stuck with.
        cmds.push(format!("set-option -w -t {id} window-size manual"));
        cmds.push(format!("set-option -w -t {id} aggressive-resize off"));
        // A program may name its pane (OSC 0/2), which is how a pane header
        // shows what runs in it.
        cmds.push(format!("set-option -w -t {id} allow-rename on"));
        // OSC passthrough, for hyperlinks, images and the rest. tmux 3.3
        // added the option (`-q`: 3.2 has none, and passes them through
        // unconditionally).
        cmds.push(format!("set-option -wq -t {id} allow-passthrough on"));
    }
    if before == Some(now) {
        return cmds;
    }
    match now {
        WindowSetup::Unlisted => {}
        // A tab's topmost pane sits at y=1, leaving the border row that
        // PaneLayout draws the pane header into; blank, so nothing of tmux's
        // own shows through.
        WindowSetup::Tab => {
            cmds.push(format!("set-option -w -t {id} pane-border-status top"));
            cmds.push(format!("set-option -w -t {id} pane-border-format ' '"));
        }
        // A sidebar is drawn headerless and sized without that row: leaving
        // it on costs the pane a line of content. A window is first seen
        // untagged (the marker lands a beat after `%window-add`), so it was
        // set up as a tab before it turned out to be a sidebar.
        WindowSetup::Sidebar => {
            cmds.push(format!("set-option -w -t {id} pane-border-status off"));
        }
        // A float's window is sized to the float (`size_windows`), and its
        // pane is that whole window: the float is drawn that many rows tall,
        // header apart. Listed untagged first, as a sidebar can be, it would
        // keep a tab's border row and its pane come out a row short.
        WindowSetup::Float | WindowSetup::Hidden => {
            cmds.push(format!("set-option -w -t {id} pane-border-status off"));
        }
    }
    cmds
}
