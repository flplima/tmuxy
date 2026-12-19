use crate::constants::tmux_formats::TmuxList;
use crate::PaneId;

/// Printed (`display-message -p`) right BEFORE the aggregator's own
/// capture-pane, carrying the pane id. Routed by arrival order or output
/// shape, any other reply (a send-keys ack has EMPTY output, just like a
/// blank pane's capture) could steal a pending capture and put one pane's
/// content into another.
pub const CAPTURE_BEGIN_MARKER: &str = "TMUXY_CAP_BEGIN";
/// Marker printed immediately AFTER a self-issued capture-pane command.
pub const CAPTURE_END_MARKER: &str = "TMUXY_CAP_END";

/// Brackets for a command whose output is wanted back — see
/// [`Markers::reply_wrapped_lines`].
pub const REPLY_BEGIN_MARKER: &str = "TMUXY_RPY_BEGIN";
pub const REPLY_END_MARKER: &str = "TMUXY_RPY_END";

/// Brackets for the `show-buffer` that mirrors a copy-mode yank.
pub const BUFFER_BEGIN_MARKER: &str = "TMUXY_BUF_BEGIN";
pub const BUFFER_END_MARKER: &str = "TMUXY_BUF_END";

/// Brackets for the `list-clients` that asks, before a view mode is closed,
/// whether a terminal client is looking at it. The BEGIN marker carries the
/// pane's id, as a capture's does.
pub const CLIENTS_BEGIN_MARKER: &str = "TMUXY_CLI_BEGIN";
pub const CLIENTS_END_MARKER: &str = "TMUXY_CLI_END";

/// Brackets for the aggregator's own `list-panes`, `list-windows` and stash
/// list. The BEGIN marker names the list (`TmuxList::name`), so its rows are
/// read as that list's and never told apart by what they look like.
pub const LIST_BEGIN_MARKER: &str = "TMUXY_LS_BEGIN";
pub const LIST_END_MARKER: &str = "TMUXY_LS_END";

/// Printed with the server's `#{version}` after it, once, when the monitor
/// attaches ([`Markers::version_read_command`]): the [`TmuxCaps`] of the
/// server in use, a remote one included.
///
/// [`TmuxCaps`]: crate::tmux_compat::TmuxCaps
pub const VERSION_MARKER: &str = "TMUXY_VERSION";

/// The `list-clients` format of [`Markers::clients_read_command`]: whether
/// the client is a control client, and the group and name of its session.
pub const LIST_CLIENTS_FORMAT: &str = "#{client_control_mode},#{session_group},#{session_name}";

/// One of the aggregator's own reads: a single command whose answer is the
/// block right after its BEGIN marker's (each command of a control-mode
/// command list gets its own `%begin`/`%end` block, in order), so the answer
/// is taken by position, never by what it says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Read {
    /// A `capture-pane` of the pane, and where tmux's cursor was in it (see
    /// [`Markers::capture_command`]).
    Capture(PaneId, Option<(u32, u32)>),
    /// The `list-clients` asked before a view mode on the pane is closed.
    Clients(PaneId),
    /// The `show-buffer` that mirrors a copy-mode yank.
    Buffer,
    /// One of the lists the aggregator keeps its state from.
    List(TmuxList),
}

/// The marker lines one aggregator asks tmux to print, and recognises.
///
/// A marker block and a `capture-pane` block arrive on the same connection,
/// and what a capture prints is whatever the pane shows — so a marker that
/// is only a fixed word can be printed by any program (`cat` of a file is
/// enough). Read as tmuxy's own, a pane showing `TMUXY_CAP_END` closed its
/// own capture early and left it pending forever, and every client that
/// connected afterwards waited for a first state that never came. Every
/// marker therefore carries a token drawn from the OS random source when the
/// aggregator is made. It travels only on the control-mode connection: a
/// `display-message -p` prints to the client that ran it, never into a
/// pane's output. (tmux's message log keeps the commands a client ran, but
/// only a program with the tmux socket reads it, and that program can run any
/// tmux command it likes.) A13 in `docs/INVARIANTS.md`.
#[derive(Debug, Clone)]
pub struct Markers {
    token: String,
}

impl Markers {
    /// Hex, so neither `display-message`'s format and strftime expansion
    /// nor tmux's command parser reads anything into it.
    pub(super) fn fresh() -> Self {
        Self {
            token: crate::random::token(),
        }
    }

    pub fn tag(&self, marker: &str) -> String {
        format!("{marker} {}", self.token)
    }

    /// What follows `marker`'s tag in `line`, when `line` is that marker
    /// with this aggregator's token — and `None` for anything else, however
    /// closely it imitates one.
    pub(super) fn after<'a>(&self, line: &'a str, marker: &str) -> Option<&'a str> {
        let rest = line
            .strip_prefix(marker)?
            .strip_prefix(' ')?
            .strip_prefix(self.token.as_str())?;
        (rest.is_empty() || rest.starts_with(' ')).then(|| rest.trim())
    }

    fn is(&self, line: &str, marker: &str) -> bool {
        self.after(line, marker) == Some("")
    }

    pub(super) fn argument<T: std::str::FromStr>(&self, line: &str, marker: &str) -> Option<T> {
        self.after(line, marker)?.parse().ok()
    }

    pub(super) fn read_begun(&self, line: &str) -> Option<Read> {
        // A pane id travels as bare digits (see `capture_command`).
        let pane = |marker| {
            let number = self.after(line, marker)?.parse().ok()?;
            Some(PaneId::from_number(number))
        };
        if let Some(rest) = self.after(line, CAPTURE_BEGIN_MARKER) {
            let mut fields = rest.split_whitespace().map(str::parse::<u32>);
            let pane = PaneId::from_number(fields.next()?.ok()?);
            let cursor = match (fields.next(), fields.next()) {
                (Some(Ok(x)), Some(Ok(y))) => Some((x, y)),
                _ => None,
            };
            return Some(Read::Capture(pane, cursor));
        }
        if let Some(pane) = pane(CLIENTS_BEGIN_MARKER) {
            return Some(Read::Clients(pane));
        }
        if self.is(line, BUFFER_BEGIN_MARKER) {
            return Some(Read::Buffer);
        }
        TmuxList::named(self.after(line, LIST_BEGIN_MARKER)?).map(Read::List)
    }

    fn print(&self, marker: &str, argument: Option<String>) -> String {
        let tag = self.tag(marker);
        match argument {
            Some(argument) => format!("display-message -p '{tag} {argument}'"),
            None => format!("display-message -p '{tag}'"),
        }
    }

    /// The control-mode lines that run `command` and get its output back.
    ///
    /// Control mode answers every line with a `%begin … %end|%error` block,
    /// so the blocks between the two marker blocks are the command's. The
    /// host writes the lines in one flush; the END marker's block resolves
    /// the reply (`SideEffect::Reply`).
    ///
    /// Separate LINES, not one `;` list: tmux stops a command list at its
    /// first error, so an END marker sharing the command's line would never
    /// run after a failure and the reply would hang. Separate lines are
    /// separate queue entries, each executed in send order whatever happened
    /// to the previous one — a `%error` block for the command is simply
    /// followed by the END marker's block. `command` may itself be a `;`
    /// list, or several lines (typed text is one `send-keys` per line): each
    /// of its lines goes as a line of its own, and a blank one not at all,
    /// since an empty line detaches a control-mode client.
    pub fn reply_wrapped_lines(&self, id: u64, command: &str) -> Vec<String> {
        let mut lines = vec![self.print(REPLY_BEGIN_MARKER, Some(id.to_string()))];
        lines.extend(control_mode_lines(command).map(str::to_string));
        lines.push(self.print(REPLY_END_MARKER, Some(id.to_string())));
        lines
    }

    /// The marker-bracketed capture of a pane's visible viewport. Each
    /// command of a control-mode list gets its own %begin/%end block, so the
    /// three arrive in a row: BEGIN(pane), the content, END.
    ///
    /// The pane id is embedded WITHOUT its `%`: `display-message` runs the
    /// message through strftime-style expansion, and `%<digits>` is mangled
    /// (observed on tmux 3.7: `%69` prints as 67 spaces + `%69`; other
    /// versions can swallow it entirely). Bare digits are expansion-proof;
    /// the response router re-prefixes the `%`.
    ///
    /// The BEGIN marker also carries tmux's cursor, read in the same command
    /// list as the capture: tmux runs one list without reading a pane's
    /// output in between, so the cursor is where it was in the captured
    /// screen. The one a `list-panes` reported is from another moment, which
    /// a chunked control-mode input (the v86 serial line) can put whole lines
    /// of output away from the capture; output after the capture was then
    /// drawn from that cursor, over the screen the capture had just laid
    /// down.
    ///
    /// `-J` sends a row tmux soft-wrapped joined to the next, so the
    /// emulator the capture is written into wraps it again and knows which
    /// rows ran on: a row that merely reaches the last column did not.
    pub fn capture_command(&self, pane_id: &PaneId) -> String {
        self.marker_wrapped_capture(pane_id, "")
    }

    /// `capture_command` for an explicit scrollback range (copy-mode sync).
    pub fn capture_command_range(&self, pane_id: &PaneId, start: i64, end: i64) -> String {
        self.marker_wrapped_capture(pane_id, &format!(" -S {start} -E {end}"))
    }

    pub fn list_command(&self, list: TmuxList) -> String {
        format!(
            "{} ; {} ; {}",
            self.print(LIST_BEGIN_MARKER, Some(list.name().to_string())),
            list.command(),
            self.print(LIST_END_MARKER, None),
        )
    }

    /// The re-list a window add or close needs, and the initial sync sends:
    /// panes BEFORE windows (M2 in `docs/INVARIANTS-MONITOR.md`). A window emitted
    /// before its panes are listed is a window with panes missing; the stash
    /// list is independent of that order and goes last.
    pub fn window_relist_commands(&self) -> [String; 3] {
        TmuxList::ALL.map(|list| self.list_command(list))
    }

    /// The re-list a command tmux leaves unannounced needs
    /// (`tmux_compat::relists_after`): the windows in M2's order, panes
    /// first, or the panes alone; nothing when it needs neither.
    pub fn relist_commands(&self, relists: crate::tmux_compat::Relists) -> Vec<String> {
        if relists.windows {
            self.window_relist_commands().to_vec()
        } else if relists.panes {
            self.pane_refresh_commands(&[])
        } else {
            Vec::new()
        }
    }

    /// The batch that refreshes `queued` panes: `list-panes` BEFORE every
    /// `capture-pane` (M3 in `docs/INVARIANTS-MONITOR.md`), so the cursor positions the
    /// captures are placed against are the ones tmux reports now.
    pub fn pane_refresh_commands(&self, queued: &[PaneId]) -> Vec<String> {
        let mut commands = vec![
            self.list_command(TmuxList::Panes),
            self.list_command(TmuxList::Stash),
        ];
        commands.extend(queued.iter().map(|pane| self.capture_command(pane)));
        commands
    }

    /// The line whose answer carries the server's version: the marker's
    /// tag, then `#{version}` expanded by the server itself.
    pub fn version_read_command(&self) -> String {
        self.print(VERSION_MARKER, Some("#{version}".to_string()))
    }

    /// The version a [`Self::version_read_command`] answer carries.
    pub(super) fn version_read<'a>(&self, line: &'a str) -> Option<&'a str> {
        self.after(line, VERSION_MARKER)
    }

    pub(super) fn buffer_read_command(&self, buffer_name: &str) -> String {
        format!(
            "{} ; show-buffer -b {} ; {}",
            self.print(BUFFER_BEGIN_MARKER, None),
            crate::tmux_quote(buffer_name),
            self.print(BUFFER_END_MARKER, None),
        )
    }

    /// The marker-wrapped `list-clients` that asks who is attached before
    /// the view mode on `pane_id` is closed (`on_clients_listed`).
    pub(super) fn clients_read_command(&self, pane_id: &PaneId) -> String {
        format!(
            "{} ; list-clients -F '{LIST_CLIENTS_FORMAT}' ; {}",
            self.print(CLIENTS_BEGIN_MARKER, Some(pane_id.number().to_string())),
            self.print(CLIENTS_END_MARKER, None),
        )
    }

    fn marker_wrapped_capture(&self, pane_id: &PaneId, range: &str) -> String {
        format!(
            "display-message -p -t {pane_id} '{} {} #{{cursor_x}} #{{cursor_y}}' ; capture-pane -t {pane_id} -p -e -J{range} ; {}",
            self.tag(CAPTURE_BEGIN_MARKER),
            pane_id.number(),
            self.print(CAPTURE_END_MARKER, None),
        )
    }
}

/// The control-mode lines a command is written as: one per line of it, a
/// blank one left out. Control mode reads a command per line, and an empty
/// line detaches the client — the monitor's own connection.
pub fn control_mode_lines(command: &str) -> impl Iterator<Item = &str> {
    command.split('\n').filter(|line| !line.trim().is_empty())
}
