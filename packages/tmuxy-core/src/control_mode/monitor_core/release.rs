//! Letting go of the windows on a clean shutdown: tmuxy sizes every window
//! itself (`window-size manual`), and a plain `tmux attach` after it would
//! keep that size. The last tmuxy showing the session gives them back (M19).

use super::*;

/// Every client on the server, one line each: `1` for a control-mode client
/// (`0` otherwise), the id of the session it is on, and that session's
/// group (empty outside one), last, since a group is named as freely as a
/// session. All three are formats tmux 3.2 has.
pub const CLIENTS_QUERY: &str =
    "list-clients -F '#{client_control_mode} #{session_id} #{session_group}'";

/// One `CLIENTS_QUERY` row: whether it is a control client, its session id,
/// its group.
fn client_row(line: &str) -> Option<(bool, &str, &str)> {
    let (control, rest) = line.split_once(' ')?;
    let (session, group) = rest.split_once(' ').unwrap_or((rest, ""));
    Some((control == "1", session, group))
}

impl<W> MonitorCore<W> {
    /// What to send before this client detaches for good, given
    /// `CLIENTS_QUERY`'s answer: the windows set up on this connection
    /// released (`window_release_commands`), or nothing while another
    /// control client is on this session or a session of its group. That is
    /// another tmuxy (the desktop app's other windows, a `tmuxy server` on
    /// the same socket), and a release would let tmux size the windows under
    /// it. A plain client does not count: it is who the release is for.
    ///
    /// Nothing, too, when the answer does not show this client: no session
    /// id yet, or a list that does not hold the one control client this is.
    pub fn release_commands(&self, clients: &str) -> Vec<String> {
        let Some(own) = self.aggregator.session_id() else {
            return Vec::new();
        };
        let rows: Vec<_> = clients.lines().filter_map(client_row).collect();
        let group = rows
            .iter()
            .find(|(_, session, _)| *session == own)
            .map(|(_, _, group)| *group)
            .filter(|group| !group.is_empty());
        let showing = rows
            .iter()
            .filter(|(control, session, g)| {
                *control && (*session == own || group.is_some_and(|group| group == *g))
            })
            .count();
        if showing != 1 {
            debug!(
                showing,
                "another control client shows the session: windows kept"
            );
            return Vec::new();
        }
        self.aggregator.window_release_commands()
    }
}
