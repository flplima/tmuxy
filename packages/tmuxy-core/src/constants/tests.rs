use super::*;
use tmux_formats::{Column, PaneColumn, Row, RowBuilder, StashColumn, TmuxList, WindowColumn};

fn format_of(list: TmuxList) -> &'static str {
    let command = list.command();
    let start = command.find("-F '").expect("every list names its format") + "-F '".len();
    command[start..]
        .strip_suffix('\'')
        .expect("the format closes the command")
}

#[test]
fn every_list_row_has_one_field_per_column() {
    fn check<C: Column>(list: TmuxList) {
        let mut depth = 0usize;
        let mut separators = 0usize;
        for ch in format_of(list).chars() {
            match ch {
                '{' => depth += 1,
                '}' => depth -= 1,
                ',' if depth == 0 => separators += 1,
                _ => {}
            }
        }
        assert_eq!(separators + 1, C::ALL.len(), "{list:?}");
        for column in C::ALL {
            let format = column.field().format();
            assert!(
                format.starts_with("#{") && format.ends_with('}'),
                "every column is one tmux format: {column:?} {format}"
            );
        }
    }
    check::<PaneColumn>(TmuxList::Panes);
    check::<WindowColumn>(TmuxList::Windows);
    check::<StashColumn>(TmuxList::Stash);
}

#[test]
fn a_built_row_reads_back_through_its_table() {
    let line = RowBuilder::<WindowColumn>::new()
        .set(WindowColumn::WindowId, "@3")
        .set(WindowColumn::Active, 1)
        .set(WindowColumn::Name, "build, test")
        .build();
    let row = Row::<WindowColumn>::parse(&line).expect("one field per column");
    assert_eq!(row.field(WindowColumn::WindowId), "@3");
    assert!(row.flag(WindowColumn::Active));
    assert_eq!(row.text(WindowColumn::Name), "build, test");
    assert_eq!(row.option(WindowColumn::WindowType), None);

    assert!(Row::<PaneColumn>::parse(&line).is_none());
}

/// The window subscription watches every tmuxy option a window row reads
/// but the session-scoped focus request, and the window's index.
#[test]
fn the_window_subscription_watches_each_tmuxy_window_column() {
    use super::tmux_formats::subscribe_window_meta_command;
    let command = subscribe_window_meta_command();
    for option in [
        tmux_options::WINDOW_TYPE,
        tmux_options::FLOAT_WIDTH,
        tmux_options::SIDEBAR_COLS,
        tmux_options::COLLAPSIBLE,
        tmux_options::LAYOUT,
        tmux_options::TAB_STATE,
        "window_index",
    ] {
        assert!(
            command.contains(&format!("#{{{option}}}")),
            "{option}: {command}"
        );
    }
    assert!(!command.contains(tmux_options::FOCUS_REQUEST), "{command}");
}

/// The terminal check is run by `sh`, so the only formats in it are the two
/// tmux makes itself: a name or a title a program chose would run as code.
/// It is one quoted word of the UI's line, so it holds no quote of its own.
#[test]
fn the_terminal_check_hands_sh_nothing_a_program_chose() {
    let test = empty_prompt::SHELL_HOLDS_TERMINAL;
    let formats: Vec<&str> = test
        .match_indices("#{")
        .map(|(at, _)| &test[at..at + test[at..].find('}').expect("a format closes") + 1])
        .collect();
    assert_eq!(
        formats,
        ["#{pane_pid}", "#{pane_pid}", "#{pane_tty}"],
        "{test}"
    );
    assert!(!test.contains("#("), "{test}");
    assert!(!test.contains(['\'', '\\']), "{test}");
    assert!(
        empty_prompt::own_shell_in_front().contains(&tmux_formats::shell_in_front()),
        "the pane's own shell is a shell in front first"
    );
}

/// The shell check names every shell once, as one tmux format of nested
/// binary `||`s, so tmux 3.2 (whose `||` takes two arguments) reads it.
#[test]
fn the_shell_check_names_every_shell_in_one_format() {
    let format = tmux_formats::shell_in_front();
    for shell in SHELLS {
        assert_eq!(
            format
                .matches(&format!("#{{==:#{{pane_current_command}},{shell}}}"))
                .count(),
            1,
            "{shell}: {format}"
        );
    }
    assert_eq!(
        format.matches("#{||:").count(),
        SHELLS.len() - 1,
        "{format}"
    );
    let mut depth = 0i32;
    for ch in format.chars() {
        match ch {
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        assert!(depth >= 0, "{format}");
    }
    assert_eq!(depth, 0, "{format}");
    assert!(!format.contains('\'') && !format.contains('"'), "{format}");
}

#[test]
fn every_tmuxy_option_column_is_printed_comma_escaped() {
    // Anything in a pane can write a `@tmuxy-*` option, a comma included.
    fn check<C: Column>() {
        for column in C::ALL {
            let field = column.field();
            if field.format().contains("@tmuxy-") {
                assert!(field.is_text(), "{column:?} is printed raw");
            }
        }
    }
    check::<PaneColumn>();
    check::<WindowColumn>();
    check::<StashColumn>();
}

/// The shipped `automatic-rename-format` in `tmuxy.defaults.conf` matches
/// every shell in [`SHELLS`] (with optional leading `-` for login shells), so
/// the config and `constants::SHELLS` stay in sync.
#[test]
fn automatic_rename_format_covers_every_shell() {
    let conf = include_str!("../../assets/tmuxy.defaults.conf");
    let line = conf
        .lines()
        .find(|line| {
            line.trim_start()
                .starts_with("setw -g automatic-rename-format ")
        })
        .expect("automatic-rename-format in tmuxy.defaults.conf");
    let format = line
        .split_once("automatic-rename-format '")
        .and_then(|(_, rest)| rest.strip_suffix('\''))
        .expect("single-quoted automatic-rename-format");

    let expected_regex = format!("^-?({})$", SHELLS.join("|"));
    assert!(
        format.contains(&format!(
            "#{{m/r:{expected_regex},#{{pane_current_command}}}}"
        )),
        "expected shell regex {expected_regex} in {format}"
    );
    assert!(
        format.starts_with("#{") && format.ends_with('}'),
        "must be one top-level format so CUSTOMIZE_TAB_FORMAT can embed it: {format}"
    );
    let mut depth = 0i32;
    for ch in format.chars() {
        match ch {
            '{' => depth += 1,
            '}' => depth -= 1,
            _ => {}
        }
        assert!(depth >= 0, "unbalanced braces in {format}");
    }
    assert_eq!(depth, 0, "unbalanced braces in {format}");
    assert!(!format.contains('\''), "unescaped single quote in {format}");
}
