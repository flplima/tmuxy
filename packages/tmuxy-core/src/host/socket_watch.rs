//! The one poll of every pane on the socket, run by whichever host is up.
//!
//! A pane's `@tmuxy-pane-state` is written by whatever runs in it (an
//! agent's hooks, `tmuxy pane state`, a send's question) and tmux announces
//! no option change. A monitor would see it, but there is one only while a
//! client watches that session. So the host reads every pane itself, with
//! one `list-panes -a` across every session: a read, which tmux runs safely
//! beside an attached control-mode client (docs/TMUX.md).

use std::sync::Arc;
use std::time::Duration;

use tokio::sync::watch;

pub mod agent_rules;
pub mod agent_screen;

pub const INTERVAL: Duration = Duration::from_millis(1500);

/// Tab-separated, the free-text fields last (a window name may hold a tab).
pub fn panes_format() -> String {
    use crate::constants::tmux_options::{PANE_STATUS, PANE_WIDGET, RULES_STATE};
    format!(
        "#{{pane_id}}\t#{{session_name}}\t#{{@tmuxy-notify}}\t#{{@tmuxy-pane-state}}\t\
         #{{pane_current_command}}\t#{{window_id}}\t#{{{PANE_WIDGET}}}\t#{{@tmuxy-ask}}\t\
         #{{@tmuxy-label}}\t#{{pane_pid}}\t#{{{PANE_STATUS}}}\t#{{{RULES_STATE}}}\t\
         #{{window_name}}"
    )
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PaneRow {
    pub pane_id: String,
    pub session: String,
    /// `@tmuxy-notify` as the pane resolves it (the global option).
    pub notify: String,
    pub state: String,
    pub command: String,
    /// A send's question is up on the pane: the state is the question's.
    pub asking: bool,
    pub label: String,
    /// The pane's first process, for finding the program an interpreter
    /// runs (`agent_rules::program`).
    pub pid: Option<u32>,
    /// What a report said the state is about (`@tmuxy-pane-status`): empty
    /// when no program and no shell reported it.
    pub status: String,
    /// The state the screen rules last wrote (`agent_rules`), empty for none.
    pub rules_state: String,
    pub window: String,
    /// The tab, `@N`.
    pub window_id: String,
    /// The widget the pane shows (`@tmuxy-pane-widget`), empty for none.
    pub widget: String,
}

impl PaneRow {
    /// Whether the pane's state is the one the screen rules wrote.
    pub fn state_is_the_rules(&self) -> bool {
        !self.state.is_empty() && self.state == self.rules_state
    }

    /// Whether something declared the pane's state: a program, a hook of
    /// its own, `tmuxy pane state` or a send.
    pub fn state_is_declared(&self) -> bool {
        !self.state.is_empty() && self.state != self.rules_state
    }

    /// Whether a program reported the pane's `unread` as its own `done`
    /// (OSC 7501). Not when the state was set some other way (a send that
    /// skipped its question marks the pane it typed into): nothing finished.
    pub fn has_result(&self) -> bool {
        crate::control_mode::program_status::status_is_for(&self.status, Some(&self.state))
    }

    /// What the program or an agent's hook said behind the pane's state: the
    /// question it waits on, the result it finished with. `None` when the
    /// text there was left by an earlier state.
    pub fn message(&self) -> Option<String> {
        crate::control_mode::status_message(&self.status, &self.state)
    }

    /// The program that said it ([`Self::message`]), by the name it gave:
    /// an agent whose hook ran in a shell is not the shell.
    pub fn app(&self) -> Option<String> {
        crate::control_mode::status_app(&self.status, &self.state)
    }
}

/// A line missing a field is skipped.
pub fn parse_rows(listing: &str) -> Vec<PaneRow> {
    listing
        .lines()
        .filter_map(|line| {
            let f: Vec<&str> = line.splitn(13, '\t').collect();
            let [pane_id, session, notify, state, command, window_id, widget, ask, label, pid, status, rules_state, window] =
                f[..]
            else {
                return None;
            };
            Some(PaneRow {
                pane_id: pane_id.to_string(),
                session: session.to_string(),
                notify: notify.to_string(),
                state: state.to_string(),
                command: command.to_string(),
                asking: !ask.is_empty(),
                label: label.to_string(),
                pid: pid.parse().ok(),
                status: status.to_string(),
                rules_state: rules_state.to_string(),
                window: window.to_string(),
                window_id: window_id.to_string(),
                widget: widget.to_string(),
            })
        })
        .collect()
}

/// `None` when there is no tmux server to ask.
pub fn read_panes() -> Option<Vec<PaneRow>> {
    let output = crate::session::tmux_command()
        .args(["list-panes", "-a", "-F", &panes_format()])
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| parse_rows(&String::from_utf8_lossy(&output.stdout)))
}

/// The rows as last read: empty until the first read.
pub type Rows = watch::Receiver<Arc<Vec<PaneRow>>>;

/// Take down every question on the socket whose asker is gone
/// ([`crate::ask::sweep`]). The host is the process on the tmux server's
/// machine that runs for as long as anyone looks at the panes, so a question
/// a killed sender left comes down within one pass. Run on a blocking thread.
fn sweep_questions(rows: &[PaneRow]) {
    for row in rows.iter().filter(|row| row.asking) {
        let Ok(pane) = crate::PaneId::parse(&row.pane_id) else {
            continue;
        };
        let swept = tokio::runtime::Handle::current()
            .block_on(crate::ask::sweep(&crate::ask::Subprocess, &pane));
        if swept.unwrap_or(false) {
            tracing::debug!(target: "tmuxy_core::ask", pane = %row.pane_id, "a question whose asker is gone came down");
        }
    }
}

/// Read the panes every [`INTERVAL`] for as long as the future runs,
/// correcting declared agent states from their screens, giving the other
/// agents a state from theirs (`agent_rules`), taking down questions their askers
/// left ([`sweep_questions`]), and publishing each read (a server that
/// cannot be asked publishes nothing).
pub async fn run(watch: watch::Sender<Arc<Vec<PaneRow>>>) {
    let mut corrector = agent_screen::Corrector::default();
    let mut rules = agent_rules::Rules::default();
    loop {
        tokio::time::sleep(INTERVAL).await;
        // A pass that panicked starts the next from nothing seen.
        let (back, back_rules, rows) = tokio::task::spawn_blocking(move || {
            let rows = read_panes();
            if let Some(rows) = &rows {
                corrector.pass(rows);
                rules.pass(rows);
                sweep_questions(rows);
            }
            (corrector, rules, rows)
        })
        .await
        .unwrap_or_default();
        corrector = back;
        rules = back_rules;
        if let Some(rows) = rows {
            watch.send_replace(Arc::new(rows));
        }
    }
}

pub fn channel() -> (watch::Sender<Arc<Vec<PaneRow>>>, Rows) {
    watch::channel(Arc::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The format asks for the fields `parse_rows` reads, in its order.
    #[test]
    fn the_format_has_a_field_for_each_one_a_row_reads() {
        let format = panes_format();
        let fields: Vec<&str> = format.split('\t').collect();
        assert_eq!(fields.len(), 13);
        let widget = format!("#{{{}}}", crate::constants::tmux_options::PANE_WIDGET);
        assert_eq!((fields[5], fields[6]), ("#{window_id}", widget.as_str()));
        let status = format!("#{{{}}}", crate::constants::tmux_options::PANE_STATUS);
        assert_eq!(fields[10], status);
        let rules = format!("#{{{}}}", crate::constants::tmux_options::RULES_STATE);
        assert_eq!(fields[11], rules);
    }

    #[test]
    fn a_pane_list_row_reads_into_its_fields() {
        let rows = parse_rows(
            "%3\twork\ton\tworking\tclaude\t@1\t\t\t\t4021\t\tidle\tmain\n\
             %4\twork\ton\t\tzsh\t@2\tdiff\t\tbuild\t\t\t\tside\twith\ttabs\n\
             %5\twork\toff\tneeds-input\t2.1.30\t@1\t\tMay I?\t\t77\tstate=blocked\t\tmain\n\
             %6\ttoo\tshort\n",
        );
        assert_eq!(rows.len(), 3);
        assert_eq!(
            rows[0],
            PaneRow {
                pane_id: "%3".into(),
                session: "work".into(),
                notify: "on".into(),
                state: "working".into(),
                command: "claude".into(),
                asking: false,
                label: String::new(),
                pid: Some(4021),
                status: String::new(),
                rules_state: "idle".into(),
                window: "main".into(),
                window_id: "@1".into(),
                widget: String::new(),
            }
        );
        assert_eq!(
            (rows[1].window_id.as_str(), rows[1].widget.as_str()),
            ("@2", "diff")
        );
        assert_eq!(rows[2].status, "state=blocked");
        assert_eq!(rows[1].label, "build");
        assert_eq!(rows[1].window, "side\twith\ttabs");
        assert!(rows[2].asking);
    }
}
