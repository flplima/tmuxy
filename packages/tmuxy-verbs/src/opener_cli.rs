//! `tmuxy open` on a file no part of tmuxy shows itself: which plugin's
//! `[[openers]]` opens it, and the data its command makes of the file
//! (`tmuxy_core::plugins::openers`). The preview script
//! (`tmuxy-widget-preview`) calls these two steps and does the rest.
//!
//! `find` exits 0 and prints the plugin's name and its page's path, one a
//! line · 10 no plugin opens the type (the script says what it always has) ·
//! 1 a choice that cannot be made, or a plugin that is not there · 2 `--data`
//! or `--net` with an opener. `run` runs the command and prints the folder of
//! the data file it made and the file, one a line; given `--data-file` it
//! replaces that file instead and prints nothing. Exit 0 · 1 the command
//! failed: its last lines of stderr are the message.

use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::invoke::is_pane_id;
use tmuxy_core::plugins::lockfile::Lockfile;
use tmuxy_core::plugins::openers::{self, Choice, OpenError};
use tmuxy_core::plugins::registry::Registry;

use crate::cli_json::{Answer, EXIT_FAILED, EXIT_USAGE};

/// `find`'s exit code for a type no plugin opens.
const EXIT_NOBODY: i32 = 10;

#[derive(clap::Args, Debug)]
pub struct OpenerArgs {
    #[command(subcommand)]
    step: Step,
    /// Answer failures in JSON.
    #[arg(long, global = true)]
    json: bool,
}

#[derive(clap::Subcommand, Debug)]
enum Step {
    /// Which plugin opens a file, and its page.
    Find {
        /// The file, as an absolute path.
        file: PathBuf,
        /// Open it with this plugin, this time only.
        #[arg(long)]
        with: Option<String>,
        /// Ask which plugin when several claim the type (a terminal is on
        /// stdin and stderr).
        #[arg(long)]
        ask: bool,
        /// `--data` was given.
        #[arg(long)]
        data: bool,
        /// `--net` was given.
        #[arg(long)]
        net: bool,
    },
    /// Run a plugin's opener command on a file and write its data file.
    Run {
        plugin: String,
        /// The file, as an absolute path.
        file: PathBuf,
        /// The pane the preview is in.
        #[arg(long)]
        pane: String,
        /// Replace this data file, made by an earlier run.
        #[arg(long)]
        data_file: Option<PathBuf>,
    },
}

/// What `find` decides.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Found {
    Plugin {
        name: String,
        page: PathBuf,
    },
    /// No plugin opens the type, or tmuxy shows it itself.
    Nobody,
}

/// Why `find` did not decide.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Refusal {
    pub code: i32,
    pub message: String,
}

fn refuse(code: i32, message: impl Into<String>) -> Refusal {
    Refusal {
        code,
        message: message.into(),
    }
}

impl From<OpenError> for Refusal {
    fn from(e: OpenError) -> Self {
        refuse(EXIT_FAILED, e.0)
    }
}

pub fn run(args: OpenerArgs) {
    let json = args.json;
    let dirs = Layout::current();
    let answer = Answer::new(json);
    match args.step {
        Step::Find {
            file,
            with,
            ask,
            data,
            net,
        } => {
            let stdin = std::io::stdin();
            let mut input = stdin.lock();
            let mut out = std::io::stderr();
            let asker = ask.then_some((&mut input as &mut dyn BufRead, &mut out as &mut dyn Write));
            match find(&dirs, &file, with.as_deref(), data || net, asker) {
                Ok(Found::Plugin { name, page }) => println!("{name}\n{}", page.display()),
                Ok(Found::Nobody) => std::process::exit(EXIT_NOBODY),
                Err(r) => answer.exit(r.code, &r.message),
            }
        }
        Step::Run {
            plugin,
            file,
            pane,
            data_file,
        } => match make_data(&dirs, &plugin, &file, &pane, data_file.as_deref()) {
            Ok(Some((dir, file))) => println!("{}\n{}", dir.display(), file.display()),
            Ok(None) => {}
            Err(r) => answer.exit(r.code, &r.message),
        },
    }
}

/// Which plugin opens `file`. `asker` is where a question goes and its answer
/// comes from, when there is a terminal for one.
pub(crate) fn find(
    dirs: &Layout,
    file: &Path,
    with: Option<&str>,
    data_or_net: bool,
    asker: Option<(&mut dyn BufRead, &mut dyn Write)>,
) -> Result<Found, Refusal> {
    let Some(extension) = openers::extension_of(file) else {
        return Ok(Found::Nobody);
    };
    let registry = Registry::load(dirs).map_err(|e| refuse(EXIT_FAILED, e.to_string()))?;
    let mut lock = Lockfile::load(dirs).map_err(|e| refuse(EXIT_FAILED, e.to_string()))?;
    let choice = openers::choose(&registry, &lock.open_with, &extension, with)?;
    if data_or_net && !matches!(choice, Choice::Builtin | Choice::Nobody) {
        return Err(refuse(
            EXIT_USAGE,
            format!(
                "--data and --net are for a page: a plugin opens .{extension} files, and its page gets the file's content as data"
            ),
        ));
    }
    let claim = match choice {
        Choice::Builtin | Choice::Nobody => return Ok(Found::Nobody),
        Choice::One(claim) => claim,
        Choice::Several(found) => {
            let names: Vec<&str> = found.iter().map(|c| c.plugin.name.as_str()).collect();
            let Some((input, out)) = asker else {
                return Err(refuse(
                    EXIT_FAILED,
                    format!(
                        "several plugins open .{extension} files: {}; pass --with <plugin>, or keep one with `tmuxy plugin open-with {extension} <plugin>`",
                        names.join(", ")
                    ),
                ));
            };
            let at = ask_pick(&extension, &names, input, out)?;
            lock.open_with
                .insert(extension.clone(), names[at].to_string());
            lock.save(dirs)
                .map_err(|e| refuse(EXIT_FAILED, e.to_string()))?;
            found[at]
        }
    };
    Ok(Found::Plugin {
        name: claim.plugin.name.clone(),
        page: openers::page_path(&claim)?,
    })
}

/// A numbered list of `names`, asked once; the index of the answer.
pub(crate) fn ask_pick(
    extension: &str,
    names: &[&str],
    input: &mut dyn BufRead,
    out: &mut dyn Write,
) -> Result<usize, Refusal> {
    let list: String = names
        .iter()
        .enumerate()
        .map(|(i, name)| format!("  {}) {name}\n", i + 1))
        .collect();
    let _ = write!(
        out,
        "Several plugins open .{extension} files:\n{list}Open them with which? [1-{}] ",
        names.len()
    );
    let _ = out.flush();
    let mut reply = String::new();
    input
        .read_line(&mut reply)
        .map_err(|e| refuse(EXIT_FAILED, format!("reading the answer: {e}")))?;
    reply
        .trim()
        .parse::<usize>()
        .ok()
        .filter(|n| (1..=names.len()).contains(n))
        .map(|n| n - 1)
        .ok_or_else(|| {
            refuse(
                EXIT_FAILED,
                format!(
                    "{:?} is not one of 1 to {}; nothing opened",
                    reply.trim(),
                    names.len()
                ),
            )
        })
}

/// Run `plugin`'s opener on `file`. Without `data_file` a data file is made
/// and its folder and path returned; with one, it is replaced.
pub(crate) fn make_data(
    dirs: &Layout,
    plugin: &str,
    file: &Path,
    pane: &str,
    data_file: Option<&Path>,
) -> Result<Option<(PathBuf, PathBuf)>, Refusal> {
    if !is_pane_id(pane) {
        return Err(refuse(EXIT_USAGE, format!("not a pane id: {pane}")));
    }
    let extension = openers::extension_of(file).unwrap_or_default();
    let registry = Registry::load(dirs).map_err(|e| refuse(EXIT_FAILED, e.to_string()))?;
    let found = openers::claims(&registry, &extension);
    let claim = found
        .iter()
        .find(|c| c.plugin.name == plugin)
        .ok_or_else(|| {
            refuse(
                EXIT_FAILED,
                format!("plugin {plugin:?} does not open .{extension} files"),
            )
        })?;
    let text = openers::produce(dirs, claim, file, pane, openers::TIMEOUT)?;
    match data_file {
        Some(existing) => {
            openers::replace_data(dirs, plugin, existing, &text)?;
            Ok(None)
        }
        None => Ok(Some(openers::create_data(dirs, plugin, &text)?)),
    }
}

#[cfg(test)]
mod tests;
