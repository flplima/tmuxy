//! What `tmuxy config check` says of the `@tmuxy-*` options a config sets:
//! a name tmuxy does not have, and a value the option's own parser would not
//! read, which tmuxy replaces with the default without a word. Both are
//! warnings: nothing here changes how a value is applied.

use std::path::Path;

use super::{parse_count, parse_flag, parse_opacity, MAX_TAB_OVERVIEW_COLS};
use crate::client_size::SizePolicy;
use crate::constants::tmux_options as o;
use crate::paths::Layout;
use crate::session::{ConfigProblem, ProblemKind, CLI_OPTION, CONFIG_DIR_OPTION};

/// Every `@tmuxy-*` option tmuxy has: the settings, and the tags tmuxy sets
/// itself (a test holds this to `constants/tmux_options.rs`).
const KNOWN: &[&str] = &[
    o::WINDOW_TYPE,
    o::FLOAT_PARENT,
    o::FLOAT_WIDTH,
    o::FLOAT_HEIGHT,
    o::FLOAT_DRAWER,
    o::FLOAT_BG,
    o::FLOAT_NOHEADER,
    o::SIDEBAR_COLS,
    o::SIDEBAR_HIDDEN,
    o::SIDEBAR_PANEL,
    o::PANEL,
    o::FLOAT_MINIMIZED,
    o::COLLAPSIBLE,
    o::LAYOUT,
    o::TAB_STATE,
    o::SIDEBAR_ROWS,
    o::FOCUS_REQUEST,
    o::NOTICE,
    o::PANE_RESTORE,
    o::GROUP_ID,
    o::GROUP_POS,
    o::GROUP_REV,
    o::PLUGINS,
    o::PLUGINS_REV,
    o::PANE_STATE,
    o::PANE_STATUS,
    o::SEND_HELD,
    o::SEND_QUEUED,
    o::SEND_INBOX,
    o::AGENT_INBOX,
    o::PANE_LABEL,
    o::SPAWNED_BY,
    o::AGENT,
    o::REPORT_AT,
    o::AGENT_SESSION,
    o::REVIVABLE,
    o::RULES_STATE,
    o::RULES_WHY,
    o::ASK,
    o::ASK_ANSWER,
    o::PANE_WIDGET,
    o::PANE_MIRROR,
    o::PANE_PREVIEW,
    o::PANE_PREVIEW_NET,
    o::PANE_PREVIEW_DATA,
    o::PANE_PREVIEW_SOURCE,
    o::THEME,
    o::THEME_MODE,
    o::CELL_PX,
    o::OPACITY,
    o::ACTIVE_PANE_OPACITY,
    o::INACTIVE_PANE_OPACITY,
    o::ACTIVE_TEXT_OPACITY,
    o::INACTIVE_TEXT_OPACITY,
    o::BLUR,
    o::TRANSPARENCY,
    o::PROFILE,
    o::ANIMATIONS,
    o::CURSOR_BLINK,
    o::SMOOTH_CURSOR,
    o::OPTION_AS_META,
    o::SEND_ASK,
    o::SEND_ALLOW,
    o::SEND_ALLOW_INTO,
    o::CONFIRM_CLOSE,
    o::NOTIFY,
    o::TAB_OVERVIEW_COLS,
    o::GESTURE_SWIPE_TABS,
    o::GESTURE_PINCH_ZOOM,
    o::GESTURE_PINCH_OVERVIEW,
    o::NATIVE_MENUS,
    o::SIZE,
    CLI_OPTION,
    CONFIG_DIR_OPTION,
];

/// The options that are one per name after a prefix.
const FAMILIES: &[&str] = &[o::CSS_VAR_PREFIX, o::ICON_PREFIX];

const OPACITIES: &[&str] = &[
    o::OPACITY,
    o::ACTIVE_PANE_OPACITY,
    o::INACTIVE_PANE_OPACITY,
    o::ACTIVE_TEXT_OPACITY,
    o::INACTIVE_TEXT_OPACITY,
];

const FLAGS: &[&str] = &[
    o::BLUR,
    o::TRANSPARENCY,
    o::ANIMATIONS,
    o::CURSOR_BLINK,
    o::SMOOTH_CURSOR,
    o::OPTION_AS_META,
    o::SEND_ASK,
    o::CONFIRM_CLOSE,
    o::NOTIFY,
    o::GESTURE_SWIPE_TABS,
    o::GESTURE_PINCH_ZOOM,
    o::GESTURE_PINCH_OVERVIEW,
    o::NATIVE_MENUS,
];

/// What the option's parser would not read of `value`, in words.
fn value_problem(name: &str, value: &str) -> Option<&'static str> {
    let (read, why) = if OPACITIES.contains(&name) {
        // NaN is no value a config can write, so a finite answer was read.
        (
            parse_opacity(value, f64::NAN).is_finite(),
            "not a number from 0 to 1",
        )
    } else if FLAGS.contains(&name) {
        (
            parse_flag(value, true) == parse_flag(value, false),
            "not on or off",
        )
    } else if name == o::TAB_OVERVIEW_COLS {
        (
            parse_count(value, 0, MAX_TAB_OVERVIEW_COLS) != 0,
            "not a whole number of at least 1",
        )
    } else if name == o::THEME_MODE {
        (
            matches!(value, "dark" | "light" | "auto"),
            "not dark, light or auto",
        )
    } else if name == o::SIZE {
        (
            value.trim().eq_ignore_ascii_case("smallest")
                || SizePolicy::parse(value) != SizePolicy::Smallest,
            "not smallest, largest, latest or COLSxROWS",
        )
    } else {
        return None;
    };
    (!read).then_some(why)
}

fn available_themes(layout: &Layout) -> Vec<String> {
    let mut names = crate::session::list_themes_in(&layout.user_themes());
    #[cfg(feature = "native")]
    names.extend(
        crate::plugins::themes::list(layout)
            .into_iter()
            .map(|(n, _)| n),
    );
    names
}

/// The warnings for the `@tmuxy-*` options `conf` (the text of `path`)
/// sets, checking theme names against the current layout.
pub fn option_problems(path: &Path, conf: &str) -> Vec<ConfigProblem> {
    option_problems_in(&Layout::current(), path, conf)
}

/// The warnings for the `@tmuxy-*` options `conf` (the text of `path`)
/// sets, checking theme names against `layout`'s built-in, user and plugin
/// themes.
pub fn option_problems_in(layout: &Layout, path: &Path, conf: &str) -> Vec<ConfigProblem> {
    let mut problems = Vec::new();
    let mut themes: Option<Vec<String>> = None;
    for (line, name, value) in crate::session::tmuxy_options_set(conf) {
        let known = KNOWN.contains(&name.as_str())
            || FAMILIES.iter().any(|family| name.starts_with(family));
        let message = if known {
            let Some(value) = value else {
                continue;
            };
            if name == o::THEME {
                let list = themes.get_or_insert_with(|| available_themes(layout));
                if list.iter().any(|t| t == &value) {
                    continue;
                }
                let near = crate::ui_layout::nearest(&value, list.iter().map(String::as_str))
                    .map(|near| format!("; did you mean {near}?"))
                    .unwrap_or_default();
                format!("{name} {value}: unknown theme{near}; tmuxy uses its default")
            } else {
                let Some(why) = value_problem(&name, &value) else {
                    continue;
                };
                format!("{name} {value}: {why}; tmuxy uses its default")
            }
        } else {
            let near = crate::ui_layout::nearest(&name, KNOWN.iter().copied())
                .map(|near| format!("; did you mean {near}?"))
                .unwrap_or_default();
            format!("{name} is not a tmuxy option{near}")
        };
        problems.push(ConfigProblem {
            file: path.to_path_buf(),
            line: Some(line),
            kind: ProblemKind::TmuxyOption,
            message,
        });
    }
    problems
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_option_tmuxy_has_is_known() {
        let source = include_str!("../constants/tmux_options.rs");
        for line in source.lines().filter(|l| l.starts_with("pub const")) {
            let name = line.split('"').nth(1).unwrap_or_default();
            if FAMILIES.contains(&name) {
                continue;
            }
            assert!(KNOWN.contains(&name), "{name} is missing from KNOWN");
        }
    }

    #[test]
    fn an_unknown_option_and_an_unread_value_are_warnings_with_their_line() {
        let conf = "set -g @tmuxy-opacty 0.5\n\
                    set -g @tmuxy-blur maybe\n\
                    set -g @tmuxy-opacity 0.5\n\
                    set -g @tmuxy-css-term-red '#f00'\n\
                    set -g @tmuxy-size 120x40\n\
                    set -g @tmuxy-size huge\n\
                    set -g @tmuxy-tab-overview-cols 0\n\
                    set -g @tmuxy-theme-mode dim\n\
                    set -gu @tmuxy-blur\n";
        let problems = option_problems(Path::new("tmuxy.conf"), conf);
        let found: Vec<(Option<usize>, &str)> = problems
            .iter()
            .map(|p| (p.line, p.message.as_str()))
            .collect();
        assert_eq!(
            found,
            vec![
                (
                    Some(1),
                    "@tmuxy-opacty is not a tmuxy option; did you mean @tmuxy-opacity?"
                ),
                (Some(2), "@tmuxy-blur maybe: not on or off; tmuxy uses its default"),
                (
                    Some(6),
                    "@tmuxy-size huge: not smallest, largest, latest or COLSxROWS; tmuxy uses its default"
                ),
                (
                    Some(7),
                    "@tmuxy-tab-overview-cols 0: not a whole number of at least 1; tmuxy uses its default"
                ),
                (
                    Some(8),
                    "@tmuxy-theme-mode dim: not dark, light or auto; tmuxy uses its default"
                ),
            ]
        );
        assert!(problems.iter().all(|p| p.kind.is_warning()));
    }

    #[test]
    fn an_unknown_theme_is_a_warning_while_builtin_and_user_themes_are_accepted() {
        let root = std::env::temp_dir().join(format!("tmuxy-theme-check-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let layout = Layout {
            config: root.join("config"),
            data: root.join("data"),
            state: root.join("state"),
            home: root.join("home"),
        };
        std::fs::create_dir_all(layout.user_themes()).unwrap();
        std::fs::write(layout.user_themes().join("my-custom.css"), ":root {}").unwrap();

        let conf = "set -g @tmuxy-theme nord\n\
                    set -g @tmuxy-theme my-custom\n\
                    set -g @tmuxy-theme nonexistent\n\
                    set -g @tmuxy-theme norf\n";
        let problems = option_problems_in(&layout, Path::new("tmuxy.conf"), conf);
        let _ = std::fs::remove_dir_all(&root);
        let found: Vec<(Option<usize>, &str)> = problems
            .iter()
            .map(|p| (p.line, p.message.as_str()))
            .collect();
        assert_eq!(
            found,
            vec![
                (
                    Some(3),
                    "@tmuxy-theme nonexistent: unknown theme; tmuxy uses its default"
                ),
                (
                    Some(4),
                    "@tmuxy-theme norf: unknown theme; did you mean nord?; tmuxy uses its default"
                ),
            ]
        );
    }
}
