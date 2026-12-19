use super::*;

fn top_level(cmd: &str) -> Vec<String> {
    parse(cmd).top_level().map(|c| c.text.to_string()).collect()
}

fn rewrite(session: &str, size: Option<(u32, u32)>) -> String {
    NewTab {
        from: Some(session),
        size,
        ..NewTab::default()
    }
    .command_line()
}

#[test]
fn new_window_rewrite_quotes_the_session() {
    // Session names come from servers.json / `tmuxy session connect`, so they can
    // contain whitespace (which truncated the target) or `;` (which
    // appended extra commands to the list).
    let out = rewrite("my session", None);
    assert!(out.contains("splitw -f -t 'my session' ;"), "{out}");

    let out = rewrite("evil ; kill-server", None);
    assert!(out.contains("-t 'evil ; kill-server'"), "{out}");

    let out = rewrite("it's", None);
    assert!(out.contains(r"-t 'it'\''s'"), "{out}");
}

#[test]
fn new_window_rewrite_includes_resize_only_with_a_size() {
    let sized = rewrite("tmuxy", Some((120, 40)));
    assert!(sized.contains("resizew -x 120 -y 40"), "{sized}");
    // Tabs carry no marker — the rewrite must not tag the window.
    assert!(!sized.contains("@tmuxy-window-type"), "{sized}");

    let plain = rewrite("tmuxy", None);
    assert!(!plain.contains("resizew"), "{plain}");
    assert!(!plain.contains("@tmuxy-window-type"), "{plain}");
}

/// The regression this pair of helpers exists for: the keyboard actor pins
/// every bound command, so `prefix c` never looked like a `new-window` to a
/// head-anchored check, and the raw command escaped to an external
/// subprocess against an attached control-mode client.
#[test]
fn a_list_runs_a_command_behind_the_binding_pin() {
    let pinned =
        "select-window -t @2 \\; select-pane -t %5 \\; new-window -c \"#{pane_current_path}\"";
    assert!(parse(pinned).runs(&NEW_WINDOW));
    assert!(parse("neww").runs(&NEW_WINDOW));
    // A pane pin alone (an overlay binding) is still seen through.
    assert!(parse("select-pane -t %5 \\; neww").runs(&NEW_WINDOW));
    // No false positives: `new-window` as an argument is not a verb, and a
    // different command with the same prefix does not count.
    assert!(!parse("select-pane -t %5 \\; split-window -h").runs(&NEW_WINDOW));
    assert!(!parse("send-keys -l 'new-window'").runs(&NEW_WINDOW));
    assert!(!parse("new-session -d").runs(&NEW_WINDOW));
}

/// tmux runs any prefix of a command's name no other command shares, so
/// a policy that knew only the name and the alias missed `resize-w`.
#[test]
fn a_command_is_seen_under_every_name_tmux_runs_it_by() {
    for verb in ["resize-window", "resizew", "resize-w", "resize-win"] {
        assert!(RESIZE_WINDOW.named_by(verb), "{verb}");
    }
    for verb in ["resize-", "resize-pane", "resizep", "resize-windows"] {
        assert!(!RESIZE_WINDOW.named_by(verb), "{verb}");
    }
    for verb in ["new-window", "neww", "new-w", "new-wi"] {
        assert!(NEW_WINDOW.named_by(verb), "{verb}");
    }
    for verb in ["new", "new-", "new-session", "news"] {
        assert!(!NEW_WINDOW.named_by(verb), "{verb}");
    }
}

#[test]
fn the_new_window_rewrite_keeps_the_pin_around_the_rewrite() {
    let pinned = "select-window -t @2 \\; select-pane -t %5 \\; new-window";
    let out = parse(pinned)
        .rewrite_new_window(Some((120, 40)))
        .expect("a new-window in the list");

    // The pin survives, ahead of the rewrite — the untargeted `splitw`
    // splits the queue's current pane, so the pin is what aims it at the tab
    // the user is looking at.
    assert!(
        out.starts_with("select-window -t @2 ; select-pane -t %5 ; splitw -f ; breakp ;"),
        "{out}"
    );
    assert!(out.contains("resizew -x 120 -y 40"), "{out}");
    // Control mode's line parser rejects the shell-escaped separator.
    assert!(!out.contains("\\;"), "{out}");
}

#[test]
fn the_new_window_rewrite_passes_through_unpinned_and_unrelated() {
    let bare = parse("new-window")
        .rewrite_new_window(None)
        .expect("a bare new-window still rewrites");
    assert_eq!(bare, "splitw -f ; breakp");

    assert!(parse("select-pane -t %5 \\; split-window -h")
        .rewrite_new_window(None)
        .is_none());
}

#[test]
fn a_list_splits_outside_quotes_only() {
    assert_eq!(
        top_level("splitw \\; breakp"),
        vec!["splitw ".to_string(), " breakp".to_string()]
    );
    // A separator inside single quotes is payload, not a separator.
    assert_eq!(
        top_level("send-keys -l 'a\\;b'"),
        vec!["send-keys -l 'a\\;b'".to_string()]
    );
    assert_eq!(
        top_level("send-keys -l \"a\\;b\""),
        vec!["send-keys -l \"a\\;b\"".to_string()]
    );
    assert_eq!(
        top_level("send-keys -l 'a\\;b' \\; selectp -t %1"),
        vec![
            "send-keys -l 'a\\;b' ".to_string(),
            " selectp -t %1".to_string()
        ]
    );
}

/// Every separator tmux acts on splits, read with tmux's quoting: a bare
/// `;`, a newline, and a quote a backslash escaped does not open or close
/// anything. Each of these hid a `resizew` from the router.
#[test]
fn a_list_splits_where_tmux_does() {
    let verbs = |cmd: &str| -> Vec<String> {
        parse(cmd)
            .top_level()
            .map(|c| c.verb().to_string())
            .collect()
    };
    assert_eq!(verbs("display x ; resizew -x 1"), ["display", "resizew"]);
    assert_eq!(verbs("display x\nresizew -x 1"), ["display", "resizew"]);
    assert_eq!(
        verbs("display \"\\\"\" \\; resizew"),
        ["display", "resizew"]
    );
    assert_eq!(verbs("display \\' \\; resizew"), ["display", "resizew"]);
    assert_eq!(
        verbs("display 'it'\\''s' ; resizew"),
        ["display", "resizew"]
    );
    // An open quote does not survive the end of the line.
    assert_eq!(verbs("display 'x\nresizew"), ["display", "resizew"]);
    // Quoted separators stay payload.
    assert_eq!(verbs("display 'a ; b' \"c ; d\" \"e\\\";f\""), ["display"]);
}

/// A `{ … }` block is a command list tmux runs (`if-shell`'s branches, a
/// menu item), so a command inside one, at any depth, is a command the
/// policy must see. A brace that is quoted, escaped or glued to a word
/// (`#{pane_id}`) opens nothing, in tmux or here.
#[test]
fn a_list_runs_the_commands_of_its_blocks() {
    for cmd in [
        "if-shell -F 1 { resizew -x 10 -y 10 }",
        "if-shell -F 1 {resizew}",
        "if-shell -F 1 { display x } { resize-w -x 1 }",
        "if -F 1 { if -F 1 { display x } { selectp ; resizew } }",
        "select-pane -t %1 \\; if-shell -F 1 { display -p x#{pane_id} ; resizew }",
        "display-menu -x M Yes y { resizew } No n { }",
    ] {
        assert!(parse(cmd).runs(&RESIZE_WINDOW), "{cmd:?}");
    }
    assert!(parse("if-shell -F 1 { new-window }").runs(&NEW_WINDOW));
    for cmd in [
        "display '{ resizew }'",
        "display \"{ resizew }\"",
        "display \\{ resizew \\}",
        "display x{ resizew }",
        "display-menu -x M \"resizew\" r { display x }",
    ] {
        assert!(!parse(cmd).runs(&RESIZE_WINDOW), "{cmd:?}");
    }
}

/// The rewrites split and rejoin a list at its top level only: a block
/// goes out whole, with its own separators and quoting as they came.
#[test]
fn the_top_level_keeps_brace_blocks_whole() {
    assert_eq!(
        top_level("select-pane -t %1 \\; if -F 1 { selectp -t %2 ; resizep -Z } { display \"}\" }"),
        [
            "select-pane -t %1 ",
            " if -F 1 { selectp -t %2 ; resizep -Z } { display \"}\" }"
        ]
    );
}

/// `if-shell … { new-window }` is how tmux 3.2+ lists a conditional
/// binding, and a window menu offers `{ new-window }` as an item: the
/// block keeps its shape, with the rewrite in place of each `new-window`,
/// and what the `new-window` named (its directory here) goes with it.
#[test]
fn the_new_window_rewrite_reaches_inside_blocks() {
    let out = parse("select-pane -t %5 \\; if-shell -F 1 { new-window -c x } { display y }")
        .rewrite_new_window(None);
    assert_eq!(
        out.as_deref(),
        Some("select-pane -t %5 ; if-shell -F 1 { splitw -f -c 'x' ; breakp } { display y }")
    );
    let out =
        parse("display-menu -x M \"New Pane\" p { new-pane ; join-pane } \"New Window\" w {neww}")
            .rewrite_new_window(None);
    assert_eq!(
        out.as_deref(),
        Some("display-menu -x M \"New Pane\" p { new-pane ; join-pane } \"New Window\" w { splitw -f ; breakp }")
    );
    assert_eq!(
        parse("neww ; if -F 1 { neww }")
            .rewrite_new_window(None)
            .as_deref(),
        Some("splitw -f ; breakp ; if -F 1 { splitw -f ; breakp }")
    );
}

/// The separator the frontend joins a pinned binding with is a literal on a
/// control-mode line; it becomes the bare `;` there, and nothing else moves
/// — not a `\;` inside quotes, which is text.
#[test]
fn escaped_separators_become_plain_ones_and_nothing_else_changes() {
    let pinned =
        "select-window -t @1 \\; select-pane -t %2 \\;  splitw -h -c \"#{pane_current_path}\"";
    assert_eq!(
        parse(pinned).with_plain_separators(),
        "select-window -t @1 ; select-pane -t %2 ;  splitw -h -c \"#{pane_current_path}\""
    );
    let literal = "send-keys -t %1 -l -- 'a \\; b' \\; send-keys -t %1 Enter";
    assert_eq!(
        parse(literal).with_plain_separators(),
        "send-keys -t %1 -l -- 'a \\; b' ; send-keys -t %1 Enter"
    );
    let plain = "display -p x ; display -p y";
    assert!(matches!(
        parse(plain).with_plain_separators(),
        Cow::Borrowed(_)
    ));
}

/// A command's words are as written, a block one word of the command it
/// belongs to, and the list says when tmux's own reading is in doubt.
#[test]
fn a_command_is_read_into_its_words() {
    let list = parse("run-shell -t %3 'echo \"a b\"' ; if -F 1 { display x } {selectp}");
    let top: Vec<Vec<&str>> = list.top_level().map(|c| c.words().to_vec()).collect();
    assert_eq!(
        top,
        [
            vec!["run-shell", "-t", "%3", "'echo \"a b\"'"],
            vec!["if", "-F", "1", "{ display x }", "{selectp}"],
        ]
    );
    assert!(list.has_blocks());
    assert!(!list.glued_separator && !list.unterminated_quote);
    assert!(parse("display hi; run-shell 'a'").glued_separator);
    assert!(parse("display 'hi").unterminated_quote);
    assert!(!parse("display 'hi'").has_blocks());
}

#[test]
fn a_word_is_unquoted_as_tmux_joins_it() {
    assert_eq!(unquote("'it'\\''s'").as_deref(), Some("it's"));
    assert_eq!(
        unquote("\"a \\\"b\\\" \\101\"").as_deref(),
        Some("a \"b\" A")
    );
    assert_eq!(unquote("plain\\ word").as_deref(), Some("plain word"));
    assert_eq!(unquote("'#{pane_id}'").as_deref(), Some("#{pane_id}"));
    // tmux's own letter escapes, and the octal first digit it refuses.
    assert_eq!(
        unquote("\"\\e[0m\\sx\\a\"").as_deref(),
        Some("\x1b[0m x\x07")
    );
    for unknown in ["$HOME", "\"$HOME\"", "~/x", "{ a }", "'open", "\"\\401\""] {
        assert_eq!(unquote(unknown), None, "{unknown}");
    }
}

/// The program is splitw's operand, after `--`, and the name breakp's `-n`
/// argument: tmux reads both whole, whatever they start with.
#[test]
fn a_program_or_name_that_starts_with_a_dash_is_the_new_tabs_own() {
    let argv = NewTab {
        from: Some("tmuxy"),
        program: Some("-x --help"),
        name: Some("-1"),
        ..NewTab::default()
    }
    .argv();
    let reads = crate::argv::as_tmux_reads(&argv).unwrap();
    assert_eq!(
        reads[0],
        ("splitw".to_string(), vec!["-x --help".to_string()])
    );
    let breakp = argv.split(|w| w == ";").nth(1).unwrap();
    assert_eq!(breakp.iter().position(|w| w == "-1"), Some(2), "{breakp:?}");
}

/// tmux splits its client argv on any word ending in `;`, dropping the `;`,
/// so a tab name or program ending in `;` broke `breakp -n name; -P -F ...`
/// with `unknown command: -P`. Escaping a trailing `;` as `\;` keeps it one
/// argument.
#[test]
fn a_new_tab_name_or_program_ending_in_a_semicolon_stays_one_argument() {
    let tab = NewTab {
        from: Some("%1"),
        into: Some("$0"),
        name: Some("semi;"),
        program: Some("echo hi;"),
        print_id: true,
        ..NewTab::default()
    };
    let argv = tab.argv();
    let mut parts = argv.split(|w| w == ";");
    let split = parts.next().unwrap();
    let breakp = parts.next().unwrap();
    assert_eq!(parts.next(), None, "{argv:?}");
    assert_eq!(split.last().map(String::as_str), Some("echo hi\\;"));
    assert_eq!(
        breakp,
        [
            "breakp",
            "-t",
            "$0:",
            "-n",
            "semi\\;",
            "-P",
            "-F",
            "#{window_id}"
        ]
    );
    // Control mode parses quotes, not raw argv, so the command line quotes it.
    assert!(tab.command_line().contains("-n 'semi;'"));
    for (raw, escaped) in [
        ("semi;", "semi\\;"),
        (";", "\\;"),
        ("semi\\;", "semi\\\\;"),
        ("a;b", "a;b"),
        ("plain", "plain"),
    ] {
        assert_eq!(crate::tmux_argv_word(raw), escaped, "{raw}");
    }
}

/// X13: a window selected by id gets the session target the caller holds
/// (an id, or a whole name), on every `select-window` of the list, at any
/// depth; an index, a neighbour or a qualified target is left as written.
#[test]
fn a_window_selected_by_id_is_pinned_to_the_session_target_given() {
    for (sent, session, pinned) in [
        (
            "select-window -t @3",
            "$2",
            Some("select-window -t '$2:@3'"),
        ),
        ("selectw -t @3", "=work+2", Some("selectw -t '=work+2:@3'")),
        (
            "select-window -Tt @3",
            "$2",
            Some("select-window -Tt '$2:@3'"),
        ),
        (
            "if-shell -F 1 { selectw -t @3 } ; select-window -t @4",
            "$2",
            Some("if-shell -F 1 { selectw -t '$2:@3' } ; select-window -t '$2:@4'"),
        ),
        ("select-window -t :2", "$2", None),
        ("select-window -t work:@3", "$2", None),
        ("next-window", "$2", None),
        ("select-pane -t %3", "$2", None),
        ("select-window -t @3", "", None),
    ] {
        assert_eq!(
            parse(sent).pin_window_selects_to(session).as_deref(),
            pinned,
            "{sent}"
        );
    }
}

/// X14: the tab a client's `new-window` becomes names no session, so tmux
/// opens it in the sending client's session as it is now. A name the host
/// attached with went stale on a `rename-session` (`splitw -f -t 'old'` found no
/// pane) and named the session left behind after a `switch-client`.
#[test]
fn a_new_tab_from_a_client_names_no_session() {
    for (sent, rewritten) in [
        ("new-window", "splitw -f ; breakp"),
        ("neww -t work:3 -n x", "splitw -f ; breakp -n 'x'"),
        ("neww -d", "splitw -f ; breakp -d"),
        (
            "new-window -c /tmp",
            "splitw -f -c '/tmp' ; breakp ; resizew -x 80 -y 24",
        ),
    ] {
        let size = sent.contains("-c").then_some((80, 24));
        assert_eq!(
            parse(sent).rewrite_new_window(size).as_deref(),
            Some(rewritten),
            "{sent}"
        );
    }
}
