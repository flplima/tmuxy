use super::parser::ControlModeEvent;
use super::{cell_size, images, osc, program_status};
use crate::{PaneId, WindowId};
use std::collections::{HashMap, HashSet};
use tracing::{debug, warn};

// The settling debounce uses a monotonic clock. `std::time::Instant::now()`
// panics on wasm32; web-time backs it with performance.now() in the browser.
#[cfg(not(target_arch = "wasm32"))]
pub use std::time::Instant;
#[cfg(target_arch = "wasm32")]
pub use web_time::Instant;

/// What kind of change a step made: the classes a host's emission policy
/// tells apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ChangeType {
    #[default]
    None,
    /// Pane content changed: high frequency, throttled or debounced.
    Output,
    /// Pane geometry changed: coalesced over a short debounce.
    Layout,
    /// A window came, went, was renamed or became the current one.
    Window,
    /// The focused pane of a window changed.
    Focus,
    /// Anything else (the session, a re-list): emitted at once.
    Other,
}

impl ChangeType {
    /// Whether the change belongs to a burst a multi-step script makes, the
    /// kind settling holds back and waits out.
    pub fn is_structural(self) -> bool {
        matches!(
            self,
            ChangeType::Window | ChangeType::Layout | ChangeType::Focus
        )
    }
}

/// Is this "title" a graphics escape tmux mistook for one?
///
/// tmux reads a lone APC string as a pane title (`input_exit_apc`), so a
/// program that probes for Kitty graphics support without wrapping the escape
/// in tmux's DCS passthrough names the pane after its own query — the pane
/// running Antigravity's CLI was titled `Ga=q,f=32,s=1,v=1,i=31;AAAAAA==`
/// while it drew. The payload is protocol, never something a user asked to
/// read, so the pane falls back to its process name as if no title were set.
///
/// Matched strictly — `G` then Kitty's `key=value` pairs, then an optional
/// `;payload` — so a program whose real title merely starts with a G keeps it.
/// See docs/RICH-RENDERING.md for why wrapping the escape is the fix on the
/// sending side.
fn is_graphics_payload(title: &str) -> bool {
    let Some(rest) = title.strip_prefix('G') else {
        return false;
    };
    let keys = rest.split(';').next().unwrap_or("");
    if keys.is_empty() {
        return false;
    }
    keys.split(',').all(|pair| {
        let mut halves = pair.splitn(2, '=');
        let key = halves.next().unwrap_or("");
        let value = halves.next().unwrap_or("");
        key.len() == 1
            && key.chars().all(|c| c.is_ascii_alphabetic())
            && !value.is_empty()
            && value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '+' | '.' | '_'))
    })
}

pub(super) fn shown_title(title: String) -> String {
    if is_graphics_payload(&title) {
        String::new()
    } else {
        title
    }
}

#[derive(Debug, Default)]
pub(crate) struct ProcessEventResult {
    pub state_changed: bool,
    /// Panes to capture again.
    pub panes_needing_refresh: Vec<PaneId>,
    /// The panes are listed again and none captured: what changed (a title,
    /// a pane option) rides `list-panes`, and a pane's screen only changes
    /// with its `%output`.
    pub relist_panes: bool,
    pub change_type: ChangeType,
    /// Newly decoded images: (pane, [(image id, image)]).
    pub new_images: Vec<(PaneId, Vec<(u32, super::images::StoredImage)>)>,
    /// OSC 52 clipboard writes, (pane, decoded text); no pane for a
    /// paste-buffer yank.
    pub clipboard_writes: Vec<(Option<PaneId>, String)>,
    /// The aggregator's own commands (a buffer read, a view mode closed, a
    /// collapsed window's rows evened out).
    pub commands: Vec<String>,
    /// Completed reply-wrapped commands: (reply id, everything the command
    /// printed, tmux's error when a block failed). See `reply_wrapped_lines`.
    pub command_replies: Vec<(u64, String, Option<String>)>,
    /// Notices for the person: a `%message`, or something the aggregator
    /// did on their behalf (a view mode it closed).
    pub messages: Vec<String>,
    /// URLs a pane's program asked to open in the user's browser
    /// (`ControlModeEvent::OpenUrl`).
    pub open_urls: Vec<String>,
    /// A pane tmux paused (flow control), to be resumed at once.
    pub resume: Option<PaneId>,
}

/// Outcome of a single `StateAggregator::step` call: the effects, in the
/// order the host must run them, and the class of change the step made
/// (reported even when settling holds its emission back).
#[derive(Debug, Clone, Default)]
pub struct StepResult {
    pub effects: Vec<SideEffect>,
    pub change_type: ChangeType,
}

/// What a batch of the aggregator's commands is for. The order a step
/// returns them in is load-bearing (A1 in `docs/INVARIANTS.md`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Batch {
    /// Each window's options, set once per window and kind
    /// (`window_setup_commands`), ahead of anything that sizes or draws it.
    WindowSetup,
    /// The aggregator's own commands: a yanked buffer read, a view mode
    /// closed, a collapsed window's rows evened out.
    Own,
    /// A window was added or closed: panes, then windows, then the stash
    /// (M2) — a window listed before its panes is a window with panes
    /// missing.
    WindowRelist,
    /// Panes whose content is stale: `list-panes` (and the stash), then a
    /// capture of each (M3), so the captures are placed against the cursor
    /// tmux reports now.
    PaneRefresh,
    /// A pane tmux paused (flow control), resumed.
    Resume,
}

/// Something for the person, or for the host's own stores.
#[derive(Debug, Clone)]
pub enum Notice {
    /// Freshly decoded images of a pane (a host serving image bytes keeps
    /// them; the placements ride the state).
    Images {
        pane_id: PaneId,
        images: Vec<(u32, super::images::StoredImage)>,
    },
    /// An OSC 52 clipboard write, or a copy-mode yank (`pane_id: None`).
    Clipboard {
        pane_id: Option<PaneId>,
        text: String,
    },
    /// A notice shown like a `%message`.
    Message(String),
    /// A URL a pane's program asked to open in the user's browser (the
    /// `browser` script, `$BROWSER` in every pane), as it arrived: what opens
    /// it checks it first.
    OpenUrl(String),
    /// A command tmux refused, or a link that failed.
    Error(String),
}

/// What a step asks of the host. The aggregator does no I/O: every command
/// it needs sent is here wire-ready, so a host only runs the effects in the
/// order they come — the native monitor and the wasm guest alike
/// (`monitor_core`).
#[derive(Debug, Clone)]
pub enum SideEffect {
    /// Control-mode lines to write, in order, in one flush.
    Send {
        batch: Batch,
        commands: Vec<String>,
    },
    /// A state emission is due; the class picks throttle, debounce or now.
    Emit(ChangeType),
    Notify(Notice),
    /// A command sent with `reply_wrapped_lines` has finished: `error` is
    /// tmux's message when a block of it was an `%error` — tmux stops a
    /// command list at the first failure, so `output` is then what the
    /// commands before it printed.
    Reply {
        id: u64,
        output: String,
        error: Option<String>,
    },
}

/// A sidebar window with its column width and, when the client set it, the
/// rows its column holds (`tmux_options::SIDEBAR_ROWS`).
pub type SidebarSizing = (WindowId, u32, Option<u32>);

/// A float window with the grid its size tags name ([`crate::constants::float_grid::size`]):
/// its columns and rows, `None` for a side that follows the viewport.
pub type FloatSizing = (WindowId, Option<u32>, Option<u32>);

pub struct StateAggregator {
    /// How many of the aggregator's `list-panes` tmux has answered, a failed
    /// or empty one included, so the count keeps step with the lists sent. A
    /// monitor sizing a window judges each `resizew` by the answer to a list
    /// sent AFTER it (see `monitor_core::sizing::needs_resize`).
    pub pane_reports: u64,
    /// Windows whose arrangement just dropped, with the one they had: it is
    /// undone on the next step (see `collapsible_layout_commands`).
    undo_pending: Vec<(WindowId, std::sync::Arc<dyn crate::layout::Arrangement>)>,
    /// The layouts plugins add (`set_layouts`).
    layouts: crate::layout::Layouts,
    /// The session's name: the configured one until `%session-changed`
    /// names the client's, then whatever tmux renames it to. Empty follows any.
    session_name: String,
    /// The id (`$0`) of the session this client is on, from its latest
    /// `%session-changed`, which tmux sends only to the client whose session
    /// changed (the attach, its own `switch-client`, a kill that moves it):
    /// tmux tells every control client of every session's rename and current
    /// window, so this is what picks out ours (M9), and what a window selected
    /// by id is pinned to (X13). Unknown on a core started after the attach.
    session_id: Option<String>,
    panes: HashMap<PaneId, PaneState>,
    windows: HashMap<WindowId, WindowState>,
    active_window_id: Option<WindowId>,
    /// Panes with a capture in flight: no second one is sent while one is
    /// pending (`queue_captures`: the one on its way shows every change
    /// reported before its answer), and the first state waits for the
    /// initial ones (`initial_state_ready`). A capture's reply is routed by
    /// its markers (`Markers`), never by this order.
    pending_captures: std::collections::VecDeque<PaneId>,
    /// Whether a list-panes / list-windows response has been parsed yet: the
    /// first ones are the initial sync.
    panes_synced: bool,
    windows_synced: bool,
    /// The read whose answer is the next block: its BEGIN marker's block
    /// just arrived (see `Read`).
    armed: Option<markers::Read>,
    /// `show-buffer` reads in flight, issued on `%paste-buffer-changed` to
    /// mirror a copy-mode yank.
    pending_buffer_reads: usize,
    /// Panes whose row just reported view mode: each is asked about
    /// (`clients_read_command`) on the step that parsed the row.
    view_mode_opened: Vec<PaneId>,
    /// The reply-wrapped command whose output is being collected: everything
    /// between its `TMUXY_RPY_BEGIN <id>` and `TMUXY_RPY_END <id>` marker
    /// blocks. See `reply_wrapped_lines`.
    reply_in_flight: Option<ReplyInFlight>,
    /// The token this aggregator's marker lines carry, and the commands that
    /// print them (`Markers`): a marker without it is pane output.
    markers: Markers,
    /// What the server can do, from the version it reported at attach
    /// (`Markers::version_read_command`); every workaround on until then.
    caps: crate::tmux_compat::TmuxCaps,
    /// Latest value of the session-scoped `@tmuxy-focus-request`, read as a
    /// column of `list-windows`: a one-shot request from a shell helper
    /// (`packages/tmuxy-cli/bin/tmuxy/nav`) for the client to move keyboard
    /// focus where no tmux command can (`tmux_options::FOCUS_REQUEST`). The
    /// client that acts on it unsets the option.
    focus_request: Option<String>,
    /// Latest value of the global `@tmuxy-plugins-rev`, read as a column of
    /// the `list-panes` rows. A new value tells the client to re-read the
    /// plugin inventory (`tmux_options::PLUGINS`).
    plugins_rev: Option<String>,
    /// Latest `<@tmuxy-theme>:<@tmuxy-theme-mode>`, as the theme subscription
    /// reports it (`tmux_formats::subscribe_theme_command`). A new value tells
    /// the client to read the theme settings again, so a theme picked on one
    /// client is drawn by all of them.
    theme_rev: Option<String>,
    /// The cell size `@tmuxy-cell-px` announces, as its subscription reports
    /// it (`tmux_formats::subscribe_cell_px_command`): shipped to every
    /// client, and what a `CSI 16 t` in a pane is answered with.
    cell_px: Option<cell_size::CellPx>,
    /// The notice subscription reported its starting value.
    notice_reported: bool,
    prev_state: Option<crate::TmuxState>,
    /// Panes on no client's screen, sent less often (`hidden_panes`).
    hidden_panes: hidden_panes::HiddenPanes,
    delta_seq: u64,
    /// While settling a compound command (`splitw ; breakp`), window and
    /// layout events update state without asking for an emission.
    suppress_window_emissions: bool,
    /// Panes whose screen is unknown until their capture lands: one that just
    /// appeared (a split, a group member swapped in from the stash) or whose
    /// vt100 was reset because it moved between windows (break-pane). Their
    /// `%output` is dropped until then — the capture holds it — so no update
    /// carries a screen built from a fragment: a group member swapped back
    /// in showed only what it printed since, its earlier lines gone, until
    /// the capture landed.
    panes_awaiting_capture: std::collections::HashSet<PaneId>,
    /// HIDDEN pane-group members parked in the stash session, carrying only
    /// what a group tab strip needs. Rebuilt from each `TmuxList::Stash` reply
    /// and emitted as `TmuxPane` stubs; the frontend tells a stub from the
    /// visible member by its window id (a stash window is never the active one).
    stash_members: HashMap<PaneId, StashMember>,
    /// The state of each group member as it was when it left view for the
    /// stash, kept while it is parked. Swapped back in, the member starts
    /// from its last screen, not a blank grid, and shows that until its
    /// capture lands; a blank one drew the group's pane empty for that
    /// round trip. Every pane that leaves the session lands here, and each
    /// stash reply (which follows every list-panes) keeps only its members.
    parked_panes: HashMap<PaneId, PaneState>,
    /// Whether each window has `pane-border-status top`, as the last
    /// `list-panes` showed it (`border_row`): what a layout cell's pane is.
    border_top: HashMap<WindowId, bool>,
    /// What each window has been set up as on this connection
    /// (`window_setup_commands`): tabs carry no marker to gate the setup on,
    /// so this is what makes it once per window.
    window_setup: HashMap<WindowId, window_state::WindowSetup>,
    /// Compound-command settling: while armed, window/layout emissions are
    /// held and `tick(now)` fires the consolidated emit at the deadline.
    settling_until: Option<Instant>,
    settling_started: Option<Instant>,
    settling_awaiting_first_event: bool,
    /// Windows a verb's line is reshaping (`state/arrange_ops.rs`), by the
    /// reply id the monitor sent it under (None until it is tagged): neither
    /// arranged again nor resized until that reply is in.
    shifting: HashMap<WindowId, Option<u64>>,
    /// Lines that move an arranged window's panes, for the core to send
    /// (`take_pane_moves`).
    pane_moves: Vec<String>,
}

impl StateAggregator {
    /// An aggregator that follows whichever session its client attaches to.
    pub fn new() -> Self {
        Self::with_session_name("")
    }

    /// The client's session as a target tmux reads as that session alone:
    /// its id (`$3`) from the client's latest `%session-changed`, which a
    /// rename leaves and a `switch-client` moves; its whole name (`=work`)
    /// before, as tmux last named it. `None` while neither is known.
    pub fn session_target(&self) -> Option<String> {
        match self.session_id.as_ref() {
            Some(id) => Some(id.clone()),
            None if self.session_name.is_empty() => None,
            None => Some(format!("={}", self.session_name)),
        }
    }

    /// The id (`$3`) of the session the client is on, from its latest
    /// `%session-changed`; `None` before the first.
    pub fn session_id(&self) -> Option<&str> {
        self.session_id.as_deref()
    }

    /// An aggregator for the session `session_name`: session events about
    /// any other are not its own (`names_our_session`).
    pub fn with_session_name(session_name: &str) -> Self {
        Self {
            session_name: session_name.to_string(),
            session_id: None,
            pane_reports: 0,
            panes: HashMap::new(),
            windows: HashMap::new(),
            active_window_id: None,
            pending_captures: std::collections::VecDeque::new(),
            panes_synced: false,
            windows_synced: false,
            armed: None,
            pending_buffer_reads: 0,
            view_mode_opened: Vec::new(),
            reply_in_flight: None,
            markers: Markers::fresh(),
            caps: crate::tmux_compat::TmuxCaps::default(),

            focus_request: None,
            plugins_rev: None,
            theme_rev: None,
            cell_px: None,
            notice_reported: false,
            undo_pending: Vec::new(),
            layouts: crate::layout::Layouts::default(),
            prev_state: None,
            hidden_panes: hidden_panes::HiddenPanes::default(),
            delta_seq: 0,
            suppress_window_emissions: false,
            panes_awaiting_capture: std::collections::HashSet::new(),
            stash_members: HashMap::new(),
            parked_panes: HashMap::new(),
            border_top: HashMap::new(),
            window_setup: HashMap::new(),
            settling_until: None,
            settling_started: None,
            settling_awaiting_first_event: false,
            shifting: HashMap::new(),
            pane_moves: Vec::new(),
        }
    }
}

impl StateAggregator {
    /// The marker lines this aggregator recognises, and the commands that
    /// print them: every capture, reply and buffer read sent on its
    /// connection is built here.
    pub fn markers(&self) -> &Markers {
        &self.markers
    }

    /// What the server in use can do, as far as its version says.
    pub fn caps(&self) -> crate::tmux_compat::TmuxCaps {
        self.caps
    }
}

impl Default for StateAggregator {
    fn default() -> Self {
        Self::new()
    }
}

mod arrange_ops;
mod border_row;
mod command_response;
mod current_window;
mod delta_emit;
mod events;
pub(crate) mod hidden_panes;
mod markers;
mod pane_state;
mod parsing;
mod stash_and_helpers;
mod step_and_output;
mod window_release;
mod window_state;

use command_response::ReplyInFlight;
pub use current_window::CurrentWindow;
pub use markers::{
    control_mode_lines, Markers, BUFFER_BEGIN_MARKER, BUFFER_END_MARKER, CAPTURE_BEGIN_MARKER,
    CAPTURE_END_MARKER, LIST_BEGIN_MARKER, LIST_END_MARKER, REPLY_BEGIN_MARKER, REPLY_END_MARKER,
};
#[cfg(test)]
pub(crate) use markers::{CLIENTS_BEGIN_MARKER, CLIENTS_END_MARKER, VERSION_MARKER};
pub use pane_state::PaneState;
pub(crate) use stash_and_helpers::normalize_capture_bytes;
use stash_and_helpers::{accepted_clipboard_write, MAX_STORED_IMAGES_PER_PANE};
use stash_and_helpers::{normalize_pane_command, StashMember};
pub use stash_and_helpers::{MAX_CLIPBOARD_BYTES, MAX_PANE_IMAGE_BYTES, MIN_CLIPBOARD_INTERVAL};
pub use window_state::WindowState;
use window_state::{parse_layout_panes, LayoutPane};

#[cfg(test)]
mod test_pane;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_announced_windows;
#[cfg(test)]
mod tests_awaiting_capture;
#[cfg(test)]
mod tests_border_row;
#[cfg(test)]
mod tests_capture;
#[cfg(test)]
mod tests_capture_cursor;
#[cfg(test)]
mod tests_cell_size;
#[cfg(test)]
mod tests_delta_fields;
#[cfg(test)]
mod tests_hidden_and_mirror;
#[cfg(test)]
mod tests_hyperlinks;
#[cfg(test)]
mod tests_mouse_modes;
#[cfg(test)]
mod tests_notice;
#[cfg(test)]
mod tests_panes;
#[cfg(test)]
mod tests_program_status;
#[cfg(test)]
mod tests_sidebar_and_delta;
#[cfg(test)]
mod tests_sixel;
#[cfg(test)]
mod tests_tag_commas;
#[cfg(test)]
mod tests_text_sizes;
#[cfg(test)]
mod tests_view_mode;
#[cfg(test)]
mod tests_widget_hold;
#[cfg(test)]
mod tests_windows_and_stash;
