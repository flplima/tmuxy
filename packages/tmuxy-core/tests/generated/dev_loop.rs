//! The preview widget's lines for the UI and the CLI, the pane options the
//! UI reads for itself, and the dev loop's ports and the session size a fresh
//! connection starts at for the CLI.

use std::fmt::Write as _;

use tmuxy_core::constants::{preview_lines, tmux_options, DEFAULT_SERVER_PORT, DEV_VITE_PORT};
use tmuxy_core::control_mode::{INITIAL_PTY_COLS, INITIAL_PTY_ROWS};

use super::quoted;

pub fn typescript(out: &mut String) {
    let _ = writeln!(
        out,
        "\n/** The lines `tmuxy-widget-preview` prints (`constants::preview_lines`). */\n\
         export const PREVIEW_LINES = {{\n  noTheme: {},\n  file: {},\n  rev: {},\n  data: {},\n}} as const;",
        quoted(preview_lines::NO_THEME),
        quoted(preview_lines::FILE),
        quoted(preview_lines::REV),
        quoted(preview_lines::DATA)
    );
    let _ = writeln!(
        out,
        "\n/** The pane options of a pane's state, its program's words, its label, its widget and its restore word (`tmux_options`). */\n\
         export const PANE_OPTIONS = {{\n  state: {},\n  status: {},\n  label: {},\n  widget: {},\n  restore: {},\n}} as const;",
        quoted(tmux_options::PANE_STATE),
        quoted(tmux_options::PANE_STATUS),
        quoted(tmux_options::PANE_LABEL),
        quoted(tmux_options::PANE_WIDGET),
        quoted(tmux_options::PANE_RESTORE)
    );
}

pub fn shell(out: &mut String) {
    let _ = writeln!(
        out,
        "\n# `tmuxy server`'s default port, and Vite's behind it in the dev loop.\n\
         DEFAULT_PORT={DEFAULT_SERVER_PORT}\nVITE_PORT={DEV_VITE_PORT}"
    );
    let _ = writeln!(
        out,
        "\n# The size a fresh control-mode connection starts a session at.\n\
         INITIAL_PTY_COLS={INITIAL_PTY_COLS}\nINITIAL_PTY_ROWS={INITIAL_PTY_ROWS}"
    );
    let _ = writeln!(
        out,
        "\n# The lines tmuxy-widget-preview prints for the client's preview.\n\
         PREVIEW_NO_THEME={}\nPREVIEW_FILE={}\nPREVIEW_REV={}\nPREVIEW_DATA={}",
        quoted(preview_lines::NO_THEME),
        quoted(preview_lines::FILE),
        quoted(preview_lines::REV),
        quoted(preview_lines::DATA)
    );
}
