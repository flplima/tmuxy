use std::io;
use std::path::{Path, PathBuf};

use super::*;

/// Where a pane's saved lines wait for it: beside the snapshots, one file
/// per pane, owner-only.
fn history_file(dir: &Path, session: &str, window: u32, pane: u32) -> PathBuf {
    dir.join(format!("{session}.{window}.{pane}.history"))
}

/// The panes whose saved lines go back, with the file each reads.
fn histories<'a>(
    snapshot: &'a Snapshot,
    dir: &'a Path,
) -> impl Iterator<Item = (&'a WindowSnapshot, &'a PaneSnapshot, &'a [String], PathBuf)> {
    snapshot.windows.iter().flat_map(move |w| {
        w.panes.iter().filter_map(move |p| {
            let lines = p.scrollback.as_deref().filter(|l| !l.is_empty())?;
            let file = history_file(dir, &snapshot.session, w.index, p.index);
            Some((w, p, lines, file))
        })
    })
}

/// What a pane's file holds: its saved lines, less every control character
/// but the tab. A capture holds none, so one is from a file edited by hand,
/// and the pane's terminal would read it as an escape sequence.
fn history_text(lines: &[String]) -> String {
    let mut text = String::new();
    for line in lines {
        text.extend(line.chars().filter(|c| *c == '\t' || !c.is_control()));
        text.push('\n');
    }
    text
}

/// Write the files [`history_steps`] reads, before any step runs.
pub(super) fn write_histories(snapshot: &Snapshot, options: &RestoreOptions) -> io::Result<()> {
    let Some(dir) = &options.history_dir else {
        return Ok(());
    };
    for (_, _, lines, file) in histories(snapshot, dir) {
        crate::private_files::create_dir_all(dir)?;
        crate::private_files::replace(&file, history_text(lines))?;
    }
    Ok(())
}

/// A pane's saved lines, put back into its history: the pane starts again
/// (`respawn-pane -k`, its shell has run nothing yet) as a shell line that
/// prints the file, removes it, and becomes the user's shell, as a login
/// shell the way tmux starts one (`$SHELL` is tmux's `default-shell`). The
/// lines are a file's bytes, printed: never an argument, a format or a
/// command, and there is no limit on how many.
pub(super) fn history_steps(snapshot: &Snapshot, options: &RestoreOptions, steps: &mut Vec<Step>) {
    let Some(dir) = &options.history_dir else {
        return;
    };
    for (w, p, _, file) in histories(snapshot, dir) {
        let file = crate::argv::shell_word(&file.to_string_lossy());
        steps.push(Step::Run(argv(&[
            "respawn-pane",
            "-k",
            "-t",
            &pane_target(&snapshot.session, w.index, p.index),
            "-c",
            &literal(&cwd_or_fallback(&p.cwd, options)),
            &format!("cat -- {file}; rm -f -- {file}; exec \"$SHELL\" -l"),
        ])));
    }
}

#[cfg(test)]
mod tests {
    use super::history_text;

    /// A snapshot is a file on disk: an escape sequence written into its
    /// saved lines would set the clipboard or a title once the pane prints it.
    #[test]
    fn a_control_character_in_a_saved_line_is_not_printed_back() {
        let lines = [
            "plain\ttext é 日本".to_string(),
            "\x1b]52;c;aGk=\x07set \x1b[2Jclear\r \u{9b}31m".to_string(),
        ];
        assert_eq!(
            history_text(&lines),
            "plain\ttext é 日本\n]52;c;aGk=set [2Jclear 31m\n"
        );
    }
}
