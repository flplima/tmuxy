//! `tmuxy config check`'s reads past tmux's own verdict.

use tmuxy_core::paths::Layout;

/// What a check reads besides tmux's verdict, on a build that has it: the
/// `@tmuxy-*` options of each file, and with no file named, `ui.toml`.
#[cfg(feature = "native")]
pub(super) fn check_more(
    layout: &Layout,
    named: bool,
    report: &mut tmuxy_core::session::ConfigReport,
) {
    for file in &report.files {
        if let Ok(conf) = std::fs::read_to_string(file) {
            report
                .problems
                .extend(tmuxy_core::theme::option_problems_in(layout, file, &conf));
        }
    }
    if named {
        return;
    }
    let actions = crate::ui_cli::known_actions(layout);
    if let Some((file, problems)) = tmuxy_core::plugins::ui::check(layout, &actions) {
        report.files.push(file);
        report.problems.extend(problems);
    }
}

#[cfg(not(feature = "native"))]
pub(super) fn check_more(_: &Layout, _: bool, _: &mut tmuxy_core::session::ConfigReport) {}
