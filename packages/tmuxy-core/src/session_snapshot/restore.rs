use std::path::Path;

use crate::error::TmuxError;

use super::*;

mod offer;
mod run;
pub use offer::*;
pub use run::*;

pub(super) fn group_script() -> String {
    crate::paths::Layout::current()
        .pane_group_script()
        .to_string_lossy()
        .into_owned()
}

fn group_close_command() -> String {
    crate::groups::close_command(Path::new(&group_script()))
}

/// The server option a restore's shell step leaves its answer in. Named for
/// the session being restored: two restores on one server at the same time
/// would otherwise read each other's answers.
fn answer_option(session: &str) -> String {
    format!("@tmuxy-restore-answer-{session}")
}

/// Run `shell` through `run-shell` and keep what it printed as `key`.
///
/// Not by reading run-shell's own output: tmux 3.4 does not hand that back to
/// a control client, it opens it in view-mode on the current pane, and a pane
/// in view-mode takes the keys the restore types next as mode commands, one
/// of which opens a prompt that leaves the control client answering nothing
/// more. So the shell writes into a server option, read back and cleared, and
/// always succeeds (a "returned 1" is view-mode output too); a failure
/// surfaces as an answer the next steps cannot use as a target. A client's
/// `run-shell` is relayed the same way (`control_mode/monitor_core/run_shell.rs`).
fn ask_run_shell(session: &str, key: &str, shell: &str) -> Vec<Step> {
    let option = answer_option(session);
    let relay = format!(
        "{} set-option -g {option} \"$({shell} 2>&1)\"; true",
        crate::session::tmux_shell_line()
    );
    vec![
        Step::Run(argv(&["run-shell", &crate::argv::format_literal(&relay)])),
        Step::Ask {
            key: key.to_string(),
            argv: argv(&["show-options", "-gv", &option]),
        },
        Step::Run(argv(&["set-option", "-gu", &option])),
    ]
}

/// The pane options a snapshot carries ([`capture`]): a group's id and the
/// pane's place in it.
const PANE_OPTION_NAMES: [&str; 2] = [tmux_options::GROUP_ID, tmux_options::GROUP_POS];

#[derive(Debug, Clone, Default)]
pub struct RestoreOptions {
    /// Run each offered command instead of leaving it typed at the prompt.
    pub run: bool,
    /// A directory to use when a pane's own has gone.
    pub fallback_cwd: String,
    /// The session already exists with one window at index 0 (the one
    /// `new-session -A` just made) — build onto it instead of creating one.
    /// This is the restore-on-start path, which runs over control mode after
    /// the client has attached, so there is never a clientless server.
    pub onto_existing_window: bool,
    /// The index that window has. `base-index` decides it (tmuxy's config
    /// says 1), so it is asked of tmux rather than assumed; `None` means 0.
    pub existing_window_index: Option<u32>,
}

impl Snapshot {
    /// What the first window should be made as, for a `new-session -A` that
    /// will be built onto: its name and its first pane's directory.
    pub fn first_window_hint(&self, fallback_cwd: &str) -> Option<(String, String)> {
        let first = self.windows.first()?;
        let cwd = first
            .panes
            .first()
            .map(|p| p.cwd.as_str())
            .filter(|c| !c.is_empty() && Path::new(c).is_dir())
            .unwrap_or(fallback_cwd);
        Some((first.name.clone(), cwd.to_string()))
    }
}

/// A tmux command as argv, without the `tmux` word.
pub type TmuxArgv = Vec<String>;

/// Something a restore needs tmux to run or answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    /// Run this; the output does not matter.
    Run(TmuxArgv),
    /// Run this and keep the trimmed output under `key`, for later steps to
    /// name as `#<key>#`.
    Ask { key: String, argv: TmuxArgv },
}

fn target(session: &str, window_index: u32) -> String {
    format!("{session}:{window_index}")
}

pub(super) fn pane_target(session: &str, window_index: u32, pane_index: u32) -> String {
    format!("{session}:{window_index}.{pane_index}")
}

fn cwd_or_fallback(cwd: &str, options: &RestoreOptions) -> String {
    if !cwd.is_empty() && Path::new(cwd).is_dir() {
        cwd.to_string()
    } else {
        options.fallback_cwd.clone()
    }
}

/// A saved name or folder, as tmux reads text it expands as a format (a
/// start directory, a new window's name): a program chose it, and a `#(…)`
/// in it would run.
fn literal(text: &str) -> String {
    crate::argv::format_literal(text)
}

fn argv(words: &[&str]) -> TmuxArgv {
    words.iter().map(|w| (*w).to_string()).collect()
}

/// The tmux commands that rebuild a session from its snapshot, in order.
///
/// Why the shape is what it is:
///
///   * Windows are made with `split-window ; break-pane`, never `new-window`:
///     `new-window` crashes tmux 3.5a while a control-mode client is attached
///     (docs/TMUX.md), and a restore run from the CLI is exactly that case.
///   * Panes are split in index order and the layout applied LAST: tmux maps a
///     layout's cells onto panes by their order, so a window with the right
///     number of panes takes its old layout exactly.
///   * `@tmuxy-float-parent` is a window ID, which does not survive. It is
///     looked up (`Ask`) by the parent's index after every window exists.
///   * A sidebar's window type is set last (`sidebar_steps`): the client
///     takes the column over once it sees it.
///   * Each offered command is offered (`offer_steps`), not typed or run;
///     `run` types it and adds the Enter. A program that was running is not
///     proof it should run again.
///   * A pane's saved scrollback is printed into it (`run-shell -t … printf`),
///     not typed, so what was on screen is back above a fresh prompt.
pub fn plan(snapshot: &Snapshot, options: &RestoreOptions) -> Vec<Step> {
    let mut steps = Vec::new();
    if snapshot.windows.is_empty() {
        return steps;
    }
    session_steps(snapshot, options, &mut steps);
    window_steps(snapshot, options, &mut steps);
    pane_steps(snapshot, options, &mut steps);
    hidden_member_steps(snapshot, options, &mut steps);
    float_parent_steps(snapshot, &mut steps);
    content_steps(snapshot, options, &mut steps);
    focus_steps(snapshot, &mut steps);
    sidebar_steps(snapshot, &mut steps);
    steps
}

/// The `@tmuxy-window-type` step of a window, when the snapshot names one
/// tmuxy itself sets; a snapshot naming another is not one it wrote.
fn type_step(session: &str, w: &WindowSnapshot) -> Option<Step> {
    let kind = w.window_type.as_ref().filter(|k| {
        WindowType::parse(k).is_some_and(|t| t == WindowType::Float || t.is_sidebar())
    })?;
    Some(Step::Run(argv(&[
        "set-option",
        "-w",
        "-t",
        &target(session, w.index),
        tmux_options::WINDOW_TYPE,
        kind,
    ])))
}

fn is_sidebar(w: &WindowSnapshot) -> bool {
    w.window_type
        .as_deref()
        .and_then(WindowType::parse)
        .is_some_and(|t| t.is_sidebar())
}

/// Each sidebar column becomes one, last: a client takes the column over the
/// moment it sees the type (it brings a `pane` panel's pane into the window),
/// so by then the window carries every tag, its pick among them, and the
/// restore is done typing into its pane and focusing it. A step after this
/// one would race the client's placement.
fn sidebar_steps(snapshot: &Snapshot, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    steps.extend(
        snapshot
            .windows
            .iter()
            .filter(|w| is_sidebar(w))
            .filter_map(|w| type_step(s, w)),
    );
}

fn first_cwd(w: &WindowSnapshot, options: &RestoreOptions) -> String {
    w.panes
        .first()
        .map(|p| cwd_or_fallback(&p.cwd, options))
        .unwrap_or_else(|| options.fallback_cwd.clone())
}

/// The session, with its first window — or the window `new-session -A`
/// already made, renamed and moved to the first window's index.
fn session_steps(snapshot: &Snapshot, options: &RestoreOptions, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    let Some(first) = snapshot.windows.first() else {
        return;
    };
    let first_pane_cwd = first_cwd(first, options);
    if options.onto_existing_window {
        let placeholder = options.existing_window_index.unwrap_or(0);
        steps.push(Step::Run(argv(&[
            "rename-window",
            "-t",
            &target(s, placeholder),
            "--",
            &literal(&first.name),
        ])));
        if first.index != placeholder {
            steps.push(Step::Run(argv(&[
                "move-window",
                "-s",
                &target(s, placeholder),
                "-t",
                &target(s, first.index),
            ])));
        }
    } else {
        steps.push(Step::Run(argv(&[
            "new-session",
            "-d",
            "-s",
            s,
            "-n",
            &literal(&first.name),
            "-c",
            &literal(&first_pane_cwd),
        ])));
    }
}

/// Every other window: split off the first window, break out at its index.
/// `-P -F` prints the new pane's id, and that id is what gets broken out —
/// never "the current pane", which is whatever the user is looking at.
fn window_steps(snapshot: &Snapshot, options: &RestoreOptions, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    let Some(first) = snapshot.windows.first() else {
        return;
    };
    for w in snapshot.windows.iter().skip(1) {
        let cwd = first_cwd(w, options);
        let key = format!("PANE_W{}", w.index);
        steps.push(Step::Ask {
            key: key.clone(),
            argv: argv(&[
                "split-window",
                "-d",
                "-t",
                &target(s, first.index),
                "-c",
                &literal(&cwd),
                "-P",
                "-F",
                "#{pane_id}",
            ]),
        });
        steps.push(Step::Run(argv(&[
            "break-pane",
            "-d",
            "-s",
            &format!("#{key}#"),
            "-t",
            &target(s, w.index),
            "-n",
            &w.name,
        ])));
    }
}

/// Each window's panes and layout, and its options.
fn pane_steps(snapshot: &Snapshot, options: &RestoreOptions, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    for w in &snapshot.windows {
        for p in w.panes.iter().skip(1) {
            steps.push(Step::Run(argv(&[
                "split-window",
                "-d",
                "-t",
                &target(s, w.index),
                "-c",
                &literal(&cwd_or_fallback(&p.cwd, options)),
            ])));
        }
        if !w.layout.is_empty() && w.panes.len() > 1 {
            steps.push(Step::Run(argv(&[
                "select-layout",
                "-t",
                &target(s, w.index),
                "--",
                &restorable_layout(&w.layout),
            ])));
        }
        // Only what capture writes is put back: a snapshot is a file on
        // disk, and a window option like `pane-border-format` set to `#(…)`
        // would run a shell command on every redraw.
        for (name, value) in w
            .options
            .iter()
            .filter(|(name, _)| capture::WINDOW_OPTION_NAMES.contains(&name.as_str()))
        {
            steps.push(Step::Run(argv(&[
                "set-option",
                "-w",
                "-t",
                &target(s, w.index),
                name,
                value,
            ])));
        }
        // A sidebar becomes one last (`sidebar_steps`); a float here.
        if let Some(step) = type_step(s, w).filter(|_| !is_sidebar(w)) {
            steps.push(step);
        }
        for p in &w.panes {
            let pane = pane_target(s, w.index, p.index);
            for (name, value) in p
                .options
                .iter()
                .filter(|(name, _)| PANE_OPTION_NAMES.contains(&name.as_str()))
            {
                steps.push(Step::Run(argv(&[
                    "set-option",
                    "-p",
                    "-t",
                    &pane,
                    name,
                    value,
                ])));
            }
            // A visible member is armed like a parked one (`park` arms those):
            // without it the member whose program exits is removed by tmux
            // outright, its group with it, and the parked siblings are
            // orphaned. The hook names the pane by id, which is asked for.
            if p.options.contains_key(tmux_options::GROUP_ID) {
                let key = format!("MEMBER{}_{}", w.index, p.index);
                steps.push(Step::Ask {
                    key: key.clone(),
                    argv: argv(&["display-message", "-p", "-t", &pane, "#{pane_id}"]),
                });
                steps.extend(
                    crate::groups::arm(&format!("#{key}#"), &group_close_command())
                        .iter()
                        .flat_map(|inv| inv.commands.iter().cloned())
                        .map(Step::Run),
                );
            }
        }
    }
}

/// Hidden group members, now that every visible member carries its tag:
/// each is split off its group's visible member and parked in the stash
/// (`pane-group park`, the half of `pane group add` that hides a pane),
/// which prints the new pane's id for what follows. The split and the break
/// leave the anchor's window as it was, but a layout is re-applied to be
/// sure, since the select-layout of `pane_steps` ran before the split.
fn hidden_member_steps(snapshot: &Snapshot, options: &RestoreOptions, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    let mut parked_windows = std::collections::BTreeSet::new();
    for (n, member) in snapshot.hidden.iter().enumerate() {
        let anchor = snapshot.windows.iter().find_map(|w| {
            w.panes
                .iter()
                .find(|p| {
                    p.options
                        .get(tmux_options::GROUP_ID)
                        .is_some_and(|g| member.group_id == g.as_str())
                })
                .map(|p| (w, p))
        });
        let Some((w, p)) = anchor else { continue };
        let key = format!("HID{n}");
        let park = format!(
            "bash {} park {} {} {}{}",
            crate::argv::shell_word(&group_script()),
            crate::argv::shell_word(&pane_target(s, w.index, p.index)),
            crate::argv::shell_word(member.group_id.as_str()),
            crate::argv::shell_word(&cwd_or_fallback(&member.cwd, options)),
            member
                .position
                .map(|pos| format!(" {pos}"))
                .unwrap_or_default(),
        );
        steps.extend(ask_run_shell(s, &key, &park));
        let pane = format!("#{key}#");
        if let Some(word) = &member.restore_command {
            steps.push(Step::Run(argv(&[
                "set-option",
                "-p",
                "-t",
                &pane,
                RESTORE_OPTION,
                word,
            ])));
        }
        if let Some(cmd) = member.offered_command() {
            steps.extend(offer_steps(
                &pane,
                &cmd,
                options.run,
                &format!("restore-{key}"),
            ));
        }
        parked_windows.insert(w.index);
    }
    for w in &snapshot.windows {
        if parked_windows.contains(&w.index) && !w.layout.is_empty() && w.panes.len() > 1 {
            steps.push(Step::Run(argv(&[
                "select-layout",
                "-t",
                &target(s, w.index),
                "--",
                &restorable_layout(&w.layout),
            ])));
        }
    }
}

/// Float parents, now that every window has an id.
fn float_parent_steps(snapshot: &Snapshot, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    for w in &snapshot.windows {
        if let Some(parent) = w.float_parent_index {
            let key = format!("WIN{parent}");
            steps.push(Step::Ask {
                key: key.clone(),
                argv: argv(&[
                    "display-message",
                    "-p",
                    "-t",
                    &target(s, parent),
                    "#{window_id}",
                ]),
            });
            steps.push(Step::Run(argv(&[
                "set-option",
                "-w",
                "-t",
                &target(s, w.index),
                tmux_options::FLOAT_PARENT,
                &format!("#{key}#"),
            ])));
        }
    }
}

/// What each pane was doing: its scrollback printed back, its program offered.
fn content_steps(snapshot: &Snapshot, options: &RestoreOptions, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    for w in &snapshot.windows {
        for p in &w.panes {
            let pane = pane_target(s, w.index, p.index);
            if let Some(lines) = &p.scrollback {
                if !lines.is_empty() {
                    // Printed, not typed: `-l` would send it to the shell.
                    let text = lines.join("\n");
                    steps.push(Step::Run(argv(&[
                        "run-shell",
                        "-t",
                        &pane,
                        &crate::argv::format_literal(&format!(
                            "printf '%s\\n' {}",
                            crate::argv::shell_word(&text)
                        )),
                    ])));
                }
            }
            if let Some(cmd) = p.offered_command() {
                // tmuxy's own sidebar widget and Customize pane run without
                // asking; any other command a snapshot names, in a sidebar or
                // not, is offered. The sidebar is known by its window, so its
                // pane keeps no word; a Customize pane keeps its own.
                let sidebar = w.window_type.as_deref() == Some(WindowType::SidebarLeft.as_str())
                    && cmd == LEFT_SIDEBAR_WIDGET;
                let chrome = sidebar || cmd == CUSTOMIZE_WIDGET;
                if let (Some(word), false) = (&p.restore_command, sidebar) {
                    // The program's own word outlives the offer: typed and
                    // not run, it would otherwise be gone from the next save.
                    steps.push(Step::Run(argv(&[
                        "set-option",
                        "-p",
                        "-t",
                        &pane,
                        RESTORE_OPTION,
                        word,
                    ])));
                }
                let token = format!("restore-{}-{}", w.index, p.index);
                steps.extend(offer_steps(&pane, &cmd, options.run || chrome, &token));
            }
        }
    }
}

/// Focus, last but for the sidebars (`sidebar_steps`): the active pane of
/// every window, then the active window.
fn focus_steps(snapshot: &Snapshot, steps: &mut Vec<Step>) {
    let s = &snapshot.session;
    for w in &snapshot.windows {
        if let Some(p) = w.panes.iter().find(|p| p.active) {
            steps.push(Step::Run(argv(&[
                "select-pane",
                "-t",
                &pane_target(s, w.index, p.index),
            ])));
        }
    }
    if let Some(w) = snapshot.windows.iter().find(|w| w.active) {
        steps.push(Step::Run(argv(&[
            "select-window",
            "-t",
            &target(s, w.index),
        ])));
    }
}
