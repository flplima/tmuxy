//! Telling the person at a session something from a process outside the
//! monitor: a plugin's action that failed with no pane to say it in.

use crate::argv::format_literal;
use crate::constants::tmux_options::NOTICE;
use crate::paths::Layout;
use crate::run_shell;
use crate::tmux_compat::TmuxCaps;

/// Show `text`, one line, to whoever looks at `pane`: tmux's own message, and
/// on a tmux that sends a control client none (before 3.4) the session's
/// [`NOTICE`] as well, which the monitor of every tmuxy client is subscribed
/// to. Best effort: a caller with something to keep logs it too.
pub fn show(dirs: &Layout, pane: &str, text: &str) {
    let tmux = |argv: &[&str]| {
        let argv: Vec<String> = argv.iter().map(|word| word.to_string()).collect();
        run_shell::tmux(dirs, &argv)
    };
    // tmux reads the message as a time format first (`%d` is the day), and
    // expands the `#` formats in what comes of it.
    let message = format_literal(text).replace('%', "%%");
    let _ = tmux(&["display-message", "-t", pane, &message]);
    let Ok(server) = tmux(&[
        "display-message",
        "-p",
        "-t",
        pane,
        "#{version}|#{session_id}|#{session_group}",
    ]) else {
        return;
    };
    let mut fields = server.trim_end().splitn(3, '|');
    let mut field = || fields.next().unwrap_or_default();
    let (version, session, group) = (field(), field(), field());
    if TmuxCaps::from_version(version).sends_messages() {
        return;
    }
    let clients = tmux(&[
        "list-clients",
        "-F",
        "#{client_control_mode}|#{client_activity}|#{session_id}|#{session_group}",
    ])
    .unwrap_or_default();
    if let Some(session) = latest_session(&clients, session, group) {
        let value = format!("{}:{text}", crate::random::token());
        let _ = tmux(&["set-option", "-t", session, NOTICE, &value]);
    }
}

/// The session of the control client used last among those on `session` or
/// one grouped with it (a desktop window has a session of its own, with the
/// same panes): the one client tmux would send its `%message` to.
fn latest_session<'a>(clients: &'a str, session: &str, group: &str) -> Option<&'a str> {
    clients
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(4, '|');
            let control = fields.next()? == "1";
            let activity: u64 = fields.next()?.parse().ok()?;
            let (id, its_group) = (fields.next()?, fields.next()?);
            let same = id == session || (!group.is_empty() && its_group == group);
            (control && same).then_some((activity, id))
        })
        .max_by_key(|(activity, _)| *activity)
        .map(|(_, id)| id)
}

#[cfg(test)]
mod tests {
    use super::latest_session;

    #[test]
    fn the_notice_goes_to_the_control_client_used_last_on_the_panes_sessions() {
        let clients = "0|90|$1|work\n1|10|$1|work\n1|30|$2|work\n1|99|$3|\n";
        assert_eq!(latest_session(clients, "$1", "work"), Some("$2"));
        assert_eq!(latest_session(clients, "$1", ""), Some("$1"));
        assert_eq!(latest_session(clients, "$3", ""), Some("$3"));
        assert_eq!(latest_session("0|90|$1|\n", "$1", ""), None);
    }
}
