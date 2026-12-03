//! `tmuxy ui panel-run <id>`: the process of a plugin's `pane` or `page`
//! panel's pane (docs/PLUGINS-UI.md). The client's command line carries the
//! panel's id only; what it runs is resolved here, from the plugin's own
//! manifest, at every start.

use std::os::unix::process::CommandExt;

use tmuxy_core::paths::Layout;
use tmuxy_core::plugins::invoke;

/// Become the panel's program: in the plugin's directory, with its
/// environment. A panel that cannot start says why in its pane and waits
/// for Enter, so the message is read before the column closes.
pub(super) fn panel_run(layout: &Layout, id: &str) -> ! {
    let why = match tmuxy_core::plugins::ui::panel_start(layout, id) {
        Ok(run) => {
            let e = invoke::panel_command(&run.argv, &run.cwd, &run.env).exec();
            format!("running {}: {e}", run.argv[0])
        }
        Err(why) => why,
    };
    eprintln!("tmuxy: panel {id}: {why}");
    if std::io::IsTerminal::is_terminal(&std::io::stdin()) {
        eprintln!("[press Enter to close]");
        let mut line = String::new();
        let _ = std::io::stdin().read_line(&mut line);
    }
    std::process::exit(1)
}
