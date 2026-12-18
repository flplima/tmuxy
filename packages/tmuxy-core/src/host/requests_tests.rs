use super::*;
use crate::control_mode::StoredImage;
use crate::host::bindings::*;
use crate::ids::test_ids::pid;

#[test]
fn parse_bindings_handles_plain_and_repeat_forms() {
    let output = "\
bind-key    -T prefix % split-window -h
bind-key -r -T prefix h resize-pane -L 5
bind-key    -T root C-Left select-pane -L
bind-key    -T prefix \\% send-keys %";
    let prefix = parse_bindings("prefix", output);
    assert_eq!(prefix.len(), 3);
    assert_eq!(prefix[0].key, "%");
    assert_eq!(prefix[0].description, "Split pane vertically");
    assert!(!prefix[0].repeat);
    assert_eq!(prefix[1].key, "h");
    assert!(prefix[1].repeat);
    // Escaped keys are unescaped.
    assert_eq!(prefix[2].key, "%");

    let root = parse_bindings("root", output);
    assert_eq!(root.len(), 1);
    assert_eq!(root[0].key, "C-Left");
    assert_eq!(root[0].description, "Select pane");
}

/// A monitor that answers every query with `answer`, recording what it
/// was asked.
fn answering(
    answer: Result<String, String>,
) -> (
    MonitorCommandSender,
    std::sync::Arc<std::sync::Mutex<Vec<String>>>,
) {
    let (tx, mut rx) = tokio::sync::mpsc::channel(8);
    let asked = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let seen = asked.clone();
    tokio::spawn(async move {
        while let Some(cmd) = rx.recv().await {
            if let MonitorCommand::RunCommandWithReply { command, reply } = cmd {
                seen.lock().unwrap().push(command);
                let (output, error) = match &answer {
                    Ok(out) => (out.clone(), None),
                    Err(e) => (String::new(), Some(e.clone())),
                };
                let _ = reply.send(crate::control_mode::CommandReply { output, error });
            }
        }
    });
    (tx, asked)
}

#[tokio::test]
async fn scrollback_is_read_through_the_monitor_in_one_query() {
    let (tx, asked) = answering(Ok("40 24 120\nhello\nworld\nnext\n".to_string()));
    let answer = scrollback_cells(&tx, &PaneId::from_number(3), -2, -1)
        .await
        .unwrap();
    assert_eq!(answer.width, 40);
    assert_eq!(answer.history_size, 120);
    assert_eq!(answer.start, -2);
    assert_eq!(answer.end, -1);
    assert_eq!(answer.cells.len(), 2, "the row after the range is not kept");
    let asked = asked.lock().unwrap();
    assert_eq!(asked.len(), 1);
    assert!(asked[0].contains("-J -t %3 -S -2 -E 0"), "{}", asked[0]);
}

/// The text of the row a range ends on, and whether it is said to run on:
/// the row after it, captured too, is what tells.
async fn last_row_of(answer: &str, start: i64, end: i64) -> (usize, String, Option<bool>) {
    let (tx, _) = answering(Ok(answer.to_string()));
    let cells = scrollback_cells(&tx, &PaneId::from_number(3), start, end)
        .await
        .unwrap()
        .cells;
    let last = cells.last().unwrap();
    let text = last.iter().map(|c| c.char.as_str()).collect();
    (cells.len(), text, last.last().and_then(|c| c.wrapped))
}

#[tokio::test]
async fn the_row_a_range_ends_on_says_whether_it_ran_on() {
    // A rule as wide as the pane, then another line: no wrap.
    assert_eq!(
        last_row_of("10 5 100\n==========\nNEXT_LINE\n", -2, -2).await,
        (1, "==========".to_string(), Some(false))
    );
    // A path longer than the pane comes joined: it ran on.
    assert_eq!(
        last_row_of("10 5 100\n/srv/data q3.csv\n", -2, -2).await,
        (1, "/srv/data ".to_string(), Some(true))
    );
    // A range down to the bottom row: tmux has no row after it to send.
    assert_eq!(
        last_row_of("10 5 100\nNEXT_LINE\n==========\n", 3, 4).await,
        (2, "==========".to_string(), None)
    );
}

#[tokio::test]
async fn scrollback_lines_out_of_range_are_clamped_to_what_tmux_parses() {
    let (tx, asked) = answering(Ok("40 24 120\nhello\n".to_string()));
    let answer = scrollback_cells(&tx, &PaneId::from_number(3), i64::MIN, i64::MAX)
        .await
        .unwrap();
    assert_eq!(answer.start, i64::from(i32::MIN));
    assert_eq!(answer.end, i64::from(i16::MAX));
    let asked = asked.lock().unwrap();
    assert!(
        asked[0].contains(&format!("-S {} -E {}", i32::MIN, i16::MAX)),
        "{}",
        asked[0]
    );
}

#[tokio::test]
async fn tmux_refusing_is_kind_tmux_and_a_gone_monitor_unavailable() {
    let (tx, _) = answering(Err("unknown command: frob".to_string()));
    let err = query(&tx, "frob").await.unwrap_err();
    assert_eq!(err, CommandError::tmux("unknown command: frob"));

    let (tx, rx) = tokio::sync::mpsc::channel(1);
    drop(rx);
    assert_eq!(
        query(&tx, "list-panes").await.unwrap_err().kind,
        crate::ErrorKind::Unavailable
    );
    assert_eq!(
        run(&tx, "list-panes").await.unwrap_err().kind,
        crate::ErrorKind::Unavailable
    );
}

#[tokio::test]
async fn restoring_a_bad_name_is_an_invalid_argument() {
    let (tx, _) = answering(Ok(String::new()));
    assert_eq!(
        restore_named("a\nkill-server", &tx).await.unwrap_err().kind,
        crate::ErrorKind::Invalid
    );
}

/// The width is tmux's or nothing: a guessed 80 re-wraps every captured
/// line at the wrong column.
#[tokio::test]
async fn scrollback_without_a_width_fails_rather_than_guessing() {
    let (tx, _) = answering(Ok("\nhello\n".to_string()));
    assert!(scrollback_cells(&tx, &PaneId::from_number(3), -10, -1)
        .await
        .is_err());
}

#[test]
fn key_bindings_parse_the_prefix_and_both_tables() {
    let parsed = KeyBindings::parse(
        "C-a\n\
         300\n\
         bind-key    -T prefix % split-window -h\n\
         bind-key -r -T prefix h resize-pane -L 5\n\
         bind-key    -T root C-Left select-pane -L\n",
    );
    assert_eq!(parsed.prefix_key, "C-a");
    assert_eq!(parsed.repeat_time_ms, 300);
    assert_eq!(parsed.prefix_bindings.len(), 2);
    assert!(parsed.prefix_bindings[1].repeat);
    assert_eq!(parsed.root_bindings.len(), 1);
    assert_eq!(parsed.root_bindings[0].key, "C-Left");
    assert!(parsed.tables.is_empty());
}

/// A table a binding enters with `switch-client -T` comes through by name,
/// `-r` or not; copy mode's tables stay out — copy mode is the client's.
#[test]
fn key_bindings_carry_every_other_table_but_copy_modes() {
    let parsed = KeyBindings::parse(
        "C-a\n\
         bind-key    -T copy-mode-vi v send-keys -X begin-selection\n\
         bind-key    -T pane x kill-pane \\; switch-client -T pane\n\
         bind-key -r -T pane H resize-pane -L 5 \\; switch-client -T pane\n\
         bind-key    -T prefix p switch-client -T pane\n\
         bind-key    -T tab c new-window\n",
    );
    assert_eq!(
        parsed.tables.keys().collect::<Vec<_>>(),
        [&"pane".to_string(), &"tab".to_string()]
    );
    let pane = &parsed.tables["pane"];
    assert_eq!(pane.len(), 2);
    assert_eq!(pane[0].command, "kill-pane \\; switch-client -T pane");
    assert!(pane[1].repeat);
    assert_eq!(parsed.prefix_bindings.len(), 1);
}

#[tokio::test]
async fn key_bindings_fall_back_to_the_default_prefix_when_tmux_cannot_answer() {
    let (tx, _) = answering(Err("no server".to_string()));
    let read = KeyBindings::read(&tx).await;
    assert_eq!(read.prefix_key, "C-b");
    assert_eq!(read.repeat_time_ms, 500);
    assert!(read.prefix_bindings.is_empty());
}

#[test]
fn source_file_is_recognised_in_both_spellings() {
    assert!(is_source_file(SOURCE_ENTRY_CONF));
    assert!(is_source_file("  source ~/.tmux.conf"));
    assert!(!is_source_file("sourcery"));
    assert!(!is_source_file("send-keys source-file"));
}

/// A binding arrives pinned (`selectp -t %1 ; source-file …`), a list can
/// source on its second line, and tmux runs any unique prefix of a verb: each
/// sources the config, and each left the bindings and theme stale.
#[test]
fn source_file_is_seen_anywhere_tmux_would_run_it() {
    assert!(is_source_file("selectp -t %1 ; source-file ~/.tmux.conf"));
    assert!(is_source_file("selectp -t %1 \\; source ~/.tmux.conf"));
    assert!(is_source_file("display-message hi\nsource-file x"));
    assert!(is_source_file("source-f ~/.tmux.conf"));
    assert!(is_source_file("if-shell -F 1 { source-file x }"));
    assert!(!is_source_file("display-message 'source-file x'"));
}

/// The client spells its Reload Config and its script paths with the two
/// variables the chain publishes; a rename on one side would leave the
/// server sourcing nothing it recognises, and every script command naming a
/// directory that is not there. The scripts dir reaches the client
/// generated; the sidebar's and Customize's widgets, literals a snapshot stores,
/// must be in it.
#[test]
fn the_client_names_the_chain_and_the_scripts_by_the_published_variables() {
    let commands = include_str!("../../../tmuxy-ui/src/domain/commands.ts");
    let entry_var = SOURCE_ENTRY_CONF.strip_prefix("source-file ").unwrap();
    assert_eq!(entry_var, format!("${}", crate::session::ENTRY_CONF_ENV));
    assert!(commands.contains(&format!("CONFIG_FILE = '{entry_var}'")));
    assert!(commands.contains("return `source-file ${CONFIG_FILE}`"));
    assert_eq!(
        crate::session_snapshot::LEFT_SIDEBAR_WIDGET,
        format!("{}/tmuxy-widget-tree", crate::paths::scripts_by_env())
    );
    assert_eq!(
        crate::session_snapshot::CUSTOMIZE_WIDGET,
        format!("{}/tmuxy-widget-customize", crate::paths::scripts_by_env())
    );
}

/// A client's Reload Config sources the entry file this process just
/// rebuilt, by its own path: the variable tmux would expand is whichever
/// process on the socket sourced a chain last.
#[test]
fn a_client_reload_sources_this_processs_own_entry_file() {
    let entry = std::path::Path::new("/st ate/tmuxy.entry.conf");
    assert_eq!(
        source_with_entry(SOURCE_ENTRY_CONF.to_string(), Some(entry)),
        "source-file '/st ate/tmuxy.entry.conf'"
    );
    assert_eq!(
        source_with_entry(format!("  {SOURCE_ENTRY_CONF} "), Some(entry)),
        "source-file '/st ate/tmuxy.entry.conf'"
    );
    assert_eq!(
        source_with_entry("source-file ~/.tmux.conf".to_string(), Some(entry)),
        "source-file ~/.tmux.conf"
    );
    assert_eq!(
        source_with_entry(SOURCE_ENTRY_CONF.to_string(), None),
        SOURCE_ENTRY_CONF
    );
}

#[tokio::test]
async fn a_running_session_is_not_restored_over() {
    // `has-session` answers without an error: the session exists.
    let (tx, asked) = answering(Ok(String::new()));
    let refused = restore_named("work", &tx).await.unwrap_err();
    assert!(refused.error.contains("already running"), "{refused}");
    assert_eq!(refused.kind, crate::ErrorKind::Invalid);
    assert_eq!(asked.lock().unwrap()[0], "has-session -t '=work'");
}

/// A monitor that cannot answer `has-session` says nothing about the
/// session: it was taken for "not running", and the restore went ahead over
/// a session that may be live.
#[tokio::test]
async fn a_session_nobody_could_ask_about_is_not_restored() {
    let (tx, rx) = tokio::sync::mpsc::channel(1);
    drop(rx);
    let refused = restore_named("work", &tx).await.unwrap_err();
    assert_eq!(refused.kind, crate::ErrorKind::Unavailable, "{refused}");
}

#[tokio::test]
async fn an_unusable_session_name_reaches_no_tmux() {
    let (tx, asked) = answering(Ok(String::new()));
    assert!(restore_named("a\nkill-server", &tx).await.is_err());
    assert!(asked.lock().unwrap().is_empty());
}

fn picture(len: usize) -> StoredImage {
    StoredImage {
        data: vec![0u8; len],
        mime_type: "image/jpeg".to_string(),
    }
}

/// A pane that keeps producing frames must not grow without limit.
///
/// The frame case is the one that bites: a program redrawing its picture
/// draws at the same anchor, so the PLACEMENTS stay at one while every frame
/// adds a new image id — and the store is otherwise only swept when the pane
/// goes away. The desktop app kept every frame until it was relaunched.
#[test]
fn a_pane_streaming_frames_stops_growing_but_keeps_the_newest() {
    let mut store = ImageStore::default();
    // A megabyte a frame, far past the cap.
    for id in 0..40u32 {
        store.insert(&pid("%1"), vec![(id, picture(1024 * 1024))]);
    }
    let total: usize = store.images.values().map(|img| img.data.len()).sum();
    assert!(
        total <= MAX_PANE_IMAGE_BYTES,
        "a streaming pane must stay under the cap, held {total}"
    );
    assert!(
        store.get(&pid("%1"), 39).is_some(),
        "the newest frame is the one on screen and must survive"
    );
    assert!(
        store.get(&pid("%1"), 0).is_none(),
        "the oldest frame is the one to drop"
    );
}

#[test]
fn an_ordinary_pane_of_pictures_is_left_alone() {
    let mut store = ImageStore::default();
    store.insert(
        &pid("%1"),
        (0..50u32).map(|id| (id, picture(200 * 1024))).collect(),
    );
    assert_eq!(store.images.len(), 50, "10MB of pictures is under the cap");
}

#[test]
fn the_cap_is_per_pane() {
    let mut store = ImageStore::default();
    store.insert(&pid("%2"), vec![(1, picture(1024))]);
    for id in 0..40u32 {
        store.insert(&pid("%1"), vec![(id, picture(1024 * 1024))]);
    }
    assert!(store.get(&pid("%2"), 1).is_some());
}

#[test]
fn a_full_state_forgets_the_pictures_of_dead_panes() {
    let mut store = ImageStore::default();
    store.insert(&pid("%1"), vec![(1, picture(10))]);
    store.insert(&pid("%2"), vec![(1, picture(10))]);
    let state: crate::TmuxState = serde_json::from_value(serde_json::json!({
        "session_name": "s",
        "active_window_id": null,
        "active_pane_id": null,
        "panes": [],
        "windows": [],
        "total_width": 80,
        "total_height": 24,
        "status_line": "",
        "focus_request": null,
    }))
    .unwrap();
    store.retain_live_panes(&state);
    assert!(store.get(&pid("%1"), 1).is_none());
    assert!(store.get(&pid("%2"), 1).is_none());
}
