//! The `tmuxy server <verb>` tools that serve nothing: plugins, session
//! snapshots, coding agents, pane groups, floats, tabs, sends, questions, the config
//! files, trace files and a pane capture as HTML. The CLI scripts call them;
//! every binary (`tmuxy-server`, the desktop app's `tmuxy server …`, and
//! `tmuxy-verbs` where neither is installed) runs them through [`Verb`]
//! without the web server being involved.
//!
//! Built without the `native` feature (the in-browser guests' `tmuxy-verbs`)
//! the verbs on tmuxy-core's async transport are left out, and each answers
//! as not available here, under the CLI's contract.

// Tests start their own helper processes: clippy.toml's spawn ban holds for
// what ships, which clippy also builds without `cfg(test)`.
#![cfg_attr(test, allow(clippy::disallowed_methods))]

mod agents;
mod ask_cli;
#[cfg(feature = "native")]
mod call_cli;
mod capture_cli;
mod cli_json;
mod config_cli;
#[cfg(feature = "native")]
mod connect_cli;
mod float_cli;
mod group_cli;
mod keymap_cli;
#[cfg(feature = "native")]
mod opener_cli;
#[cfg(feature = "native")]
mod page_capture_cli;
mod permissions_file;
#[cfg(feature = "native")]
mod plugin_cli;
#[cfg(feature = "native")]
mod preset_cli;
mod report_cli;
mod run_cli;
mod send_cli;
#[cfg(feature = "native")]
mod session_cli;
#[cfg(feature = "native")]
mod state_cli;
#[cfg(feature = "native")]
mod trace_view;
#[cfg(feature = "native")]
mod ui_cli;

use clap::Subcommand;

#[derive(Subcommand)]
pub enum Verb {
    /// Inspect a local action-trace file: print a summary, or export a
    /// Chrome-trace/Perfetto timeline with `--export` (docs/TRACING.md).
    #[cfg(feature = "native")]
    Trace(trace_view::TraceViewArgs),
    /// Save, restore, list or forget session snapshots. Backs
    /// `tmuxy session save|restore|snapshots|forget`.
    #[cfg(feature = "native")]
    Session(session_cli::SessionArgs),
    /// Pane-group operations, run inside `tmux run-shell` (`tmuxy pane
    /// group`, the `pane-group` script).
    // Hidden: `tmuxy pane group` is the user's way in.
    #[command(hide = true)]
    Group(group_cli::GroupArgs),
    /// Wire coding agents (Claude Code, Codex, Antigravity) into tmuxy: hooks
    /// that show their state, and the tmuxy skill. Backs `tmuxy agent`.
    Agent(agents::AgentArgs),
    /// Install, list, update and remove plugins, and run their actions.
    /// Backs `tmuxy plugin` (docs/PLUGINS.md).
    #[cfg(feature = "native")]
    Plugin(plugin_cli::PluginArgs),
    /// The config files tmuxy-core owns: `paths`, `reload`, `init`,
    /// `use-tmux-conf`, `doctor`. Backs `tmuxy config`.
    Config(config_cli::ConfigArgs),
    /// Every key binding, and the file and line it comes from. Backs
    /// `tmuxy keymap`.
    Keymap(keymap_cli::KeymapArgs),
    /// The layout of the menus, bars and panels: show it, hide, unhide or
    /// move an item, reset the app's changes. Backs `tmuxy ui`.
    #[cfg(feature = "native")]
    Ui(ui_cli::UiArgs),
    /// The looks plugins ship: list them, apply one, export yours. Backs
    /// `tmuxy preset`.
    #[cfg(feature = "native")]
    Preset(preset_cli::PresetArgs),
    /// Type keys, or paste text, into a pane, asking the user there first
    /// when it is not the caller's own. Backs `tmuxy pane send` and
    /// `tmuxy pane paste`, which resolve the target and the caller.
    #[command(hide = true)]
    Send(send_cli::SendArgs),
    /// List the sends waiting in line for a pane, or take one back. Backs
    /// `tmuxy pane queue`.
    #[command(hide = true)]
    SendQueue(send_cli::QueueArgs),
    /// Put a question over a pane and print the first answer. Backs
    /// `tmuxy pane ask`, which resolves the target and the caller.
    #[command(hide = true)]
    Ask(ask_cli::AskArgs),
    /// Run a method a plugin declares for the page a pane shows, and print
    /// its answer. Backs `tmuxy pane call`, which resolves the pane.
    #[cfg(feature = "native")]
    #[command(hide = true)]
    Call(call_cli::CallArgs),
    /// Ask the desktop app to reconnect to another tmux server. Backs
    /// `tmuxy connect <socket>`.
    #[cfg(feature = "native")]
    #[command(hide = true)]
    Connect(connect_cli::ConnectArgs),
    /// Check a server stage by stage, save it for the session menu and ask
    /// the desktop app to attach to it. Backs `tmuxy session connect`.
    #[cfg(feature = "native")]
    #[command(hide = true)]
    SessionConnect(connect_cli::SessionConnectArgs),
    /// Print the agent guide (the tmuxy skill). Backs `tmuxy skill`.
    Skill(agents::SkillArgs),
    /// Run a tmux command that reads, arranges or closes, inside run-shell.
    /// Backs `tmuxy run`.
    #[command(hide = true)]
    Run(run_cli::RunArgs),
    /// A new tab beside the caller's pane, and its id. Backs
    /// `tmuxy tab create`.
    #[command(hide = true)]
    NewTab(run_cli::NewTabArgs),
    /// Make a float over the caller's tab and print its pane and window.
    /// Backs `float-create` (`tmuxy pane float`).
    #[command(hide = true)]
    Float(float_cli::FloatArgs),
    /// Write the caller's pane report, or read another pane's. Backs
    /// `tmuxy pane report`, which verifies the caller's pane and resolves
    /// a target.
    #[command(hide = true)]
    Report(report_cli::ReportArgs),
    /// Where a pane's state came from, and what reads its screen. Backs
    /// `tmuxy pane state explain`, which resolves the pane.
    #[cfg(feature = "native")]
    #[command(hide = true)]
    StateExplain(state_cli::StateExplainArgs),
    /// The file of a pane that shows a page, as written. Backs
    /// `tmuxy pane capture` on one, which reads the pane's widget.
    #[cfg(feature = "native")]
    #[command(hide = true)]
    PageCapture(page_capture_cli::PageCaptureArgs),
    /// Which plugin opens a file type, and the data its command makes of a
    /// file. Backs `tmuxy open` on a file tmuxy does not show itself.
    #[cfg(feature = "native")]
    #[command(hide = true)]
    Opener(opener_cli::OpenerArgs),
    /// A `capture-pane -e` screen, on stdin, as HTML. Backs
    /// `tmuxy pane capture --format html`.
    #[command(hide = true)]
    CaptureHtml,
    /// A verb this build leaves out (see the crate's doc), as the CLI handed
    /// it over: its name, then its arguments.
    #[cfg(not(feature = "native"))]
    #[command(external_subcommand)]
    NotHere(Vec<String>),
}

/// Parse `argv` with clap. User-facing verb subcommands present `tmuxy` (or
/// `tmuxy pane` for `group`) as the program name in help and usage lines.
/// When parsing fails and `--json` appeared before `--`, answer
/// `{"ok":false,"error":...,"code":2}` on stdout and exit 2; help and version
/// still print normally and exit 0.
pub fn parse_or_exit<P, I, T>(argv: I) -> P
where
    P: clap::Parser,
    I: IntoIterator<Item = T>,
    T: Into<std::ffi::OsString>,
{
    let mut args: Vec<std::ffi::OsString> = argv.into_iter().map(Into::into).collect();
    if let Some(bin) = args
        .get(1)
        .and_then(|s| s.to_str())
        .and_then(verb_display_bin)
    {
        args[0] = std::ffi::OsString::from(bin);
    }
    match P::try_parse_from(&args) {
        Ok(parsed) => parsed,
        Err(err) => {
            if !err.use_stderr() || !wants_json(&args) {
                err.exit();
            }
            let message = clap_error_message(&err);
            cli_json::Answer::new(true).exit(cli_json::EXIT_USAGE, &message);
        }
    }
}

/// The command prefix a user types before a clap verb subcommand.
fn verb_display_bin(subcommand: &str) -> Option<&'static str> {
    match subcommand {
        "group" => Some("tmuxy pane"),
        "trace" | "session" | "agent" | "plugin" | "config" | "keymap" | "ui" | "preset"
        | "skill" => Some("tmuxy"),
        _ => None,
    }
}

fn wants_json(argv: &[std::ffi::OsString]) -> bool {
    argv.iter()
        .skip(1)
        .take_while(|arg| *arg != "--")
        .any(|arg| arg == "--json")
}

fn clap_error_message(err: &clap::Error) -> String {
    let rendered = err.to_string();
    let body = rendered
        .split("\n\nUsage:")
        .next()
        .unwrap_or(&rendered)
        .split("\nUsage:")
        .next()
        .unwrap_or(&rendered)
        .trim();
    body.strip_prefix("error: ").unwrap_or(body).to_string()
}

pub async fn run(verb: Verb) {
    end_quietly_on_a_closed_stdout();
    #[cfg(all(feature = "native", target_os = "linux"))]
    tmuxy_core::process::leave_appimage_mount();
    match verb {
        #[cfg(feature = "native")]
        Verb::Trace(args) => trace_view::run(args),
        #[cfg(feature = "native")]
        Verb::Session(args) => session_cli::run(args).await,
        Verb::Group(args) => group_cli::run(args),
        Verb::Agent(args) => agents::run(args),
        #[cfg(feature = "native")]
        Verb::Plugin(args) => plugin_cli::run(args),
        Verb::Config(args) => config_cli::run(args),
        Verb::Keymap(args) => keymap_cli::run(args),
        #[cfg(feature = "native")]
        Verb::Ui(args) => ui_cli::run(args),
        #[cfg(feature = "native")]
        Verb::Preset(args) => preset_cli::run(args),
        Verb::Send(args) => send_cli::run(args).await,
        Verb::SendQueue(args) => send_cli::run_queue(args).await,
        Verb::Ask(args) => ask_cli::run(args).await,
        #[cfg(feature = "native")]
        Verb::Call(args) => call_cli::run(args).await,
        #[cfg(feature = "native")]
        Verb::Connect(args) => connect_cli::run(args),
        #[cfg(feature = "native")]
        Verb::SessionConnect(args) => connect_cli::session_connect(args),
        Verb::Skill(args) => agents::skill(args),
        Verb::Float(args) => float_cli::run(args),
        Verb::Run(args) => run_cli::run(args),
        Verb::NewTab(args) => run_cli::tab_create(args),
        Verb::Report(args) => report_cli::run(args),
        #[cfg(feature = "native")]
        Verb::StateExplain(args) => state_cli::run(args),
        #[cfg(feature = "native")]
        Verb::PageCapture(args) => page_capture_cli::run(args).await,
        #[cfg(feature = "native")]
        Verb::Opener(args) => opener_cli::run(args),
        Verb::CaptureHtml => capture_cli::html(),
        #[cfg(not(feature = "native"))]
        Verb::NotHere(argv) => not_here(&argv),
    }
}

/// A verb is a shell tool: piped into `head`, it ends when the reader does.
/// Rust starts with SIGPIPE ignored, so the next `println!` panicked with
/// "failed printing to stdout: Broken pipe" instead. The server never runs a
/// verb, so its sockets and children keep the ignored signal.
fn end_quietly_on_a_closed_stdout() {
    #[cfg(unix)]
    // SAFETY: signal(2) only sets the process's disposition, and no code a
    // verb runs installs a SIGPIPE handler of its own.
    unsafe {
        libc::signal(libc::SIGPIPE, libc::SIG_DFL);
    }
}

/// The answer to a verb this build leaves out: a failure under the CLI's
/// contract, in JSON when the command line asked for it.
#[cfg(not(feature = "native"))]
fn not_here(argv: &[String]) -> ! {
    let verb = argv.first().map_or("", String::as_str);
    let answer = cli_json::Answer::new(argv.iter().any(|arg| arg == "--json"));
    answer.exit(
        cli_json::EXIT_FAILED,
        &format!("`{verb}` is not available here: it needs tmuxy-server, which this machine does not have"),
    )
}

#[cfg(all(test, feature = "native"))]
mod tests {
    use super::Verb;
    use clap::Parser;

    /// `--json` works on every command (`tmuxy --help`): the shell hands it to
    /// whichever verb answers, which must take it.
    #[test]
    fn every_verb_the_cli_hands_json_to_takes_it() {
        #[derive(Parser)]
        struct Cli {
            #[command(subcommand)]
            verb: Verb,
        }
        for argv in [
            &["trace", "--json"][..],
            &["trace", "--health", "--json"],
            &["skill", "--json"],
            &["session", "snapshots", "--json"],
            &["agent", "status", "--json"],
            &["config", "paths", "--json"],
            &["ui", "show", "--json"],
            &["ui", "hide", "core.x", "--json"],
            &["plugin", "list", "--json"],
            &["run", "--json", "--", "list-panes"],
            &["new-tab", "--json"],
            &["connect", "--json", "--socket", "x"],
            &["session-connect", "--json"],
            &["ask", "--json", "--target", "%3", "--", "Deploy?"],
        ] {
            let parsed = Cli::try_parse_from(std::iter::once("tmuxy").chain(argv.iter().copied()));
            assert!(parsed.is_ok(), "{argv:?}");
        }
    }
}
