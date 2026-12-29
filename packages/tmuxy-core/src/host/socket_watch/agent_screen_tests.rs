use super::*;

const CLAUDE_PERMISSION: &str = "\
● Bash(cargo test -p tmuxy-server)
  ⎿  Running…

╭──────────────────────────────────────────────────────────╮
│ Bash command                                             │
│                                                          │
│   cargo test -p tmuxy-server                             │
│   Run the server's tests                                 │
│                                                          │
│ Do you want to proceed?                                  │
│ ❯ 1. Yes                                                 │
│   2. Yes, and don't ask again for cargo test commands    │
│   3. No, and tell Claude what to do differently (esc)    │
╰──────────────────────────────────────────────────────────╯
";

const AGY_PERMISSION: &str = "\
  Requesting permission for: npm install lodash

  Do you want to proceed?
  > 1. Yes
    2. Yes, and always allow in this conversation for commands that start with 'npm install'
    3. Yes, and always allow for commands that start with 'npm install' (Persist to settings.json)
    4. No
";

const CODEX_APPROVAL: &str = "\
  Would you like to run the following command?

  $ rm -rf target

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for this command (a)
  3. No, and tell Codex what to do differently (esc)
";

const CLAUDE_COMPOSER: &str = "\
● Done. The tests pass.

  Would you like to commit this?

────────────────────────────────────────────────────────────
> 1. write the changelog
────────────────────────────────────────────────────────────
  ? for shortcuts
";

const CLAUDE_WORKING: &str = "\
● Reading the hook script.

✻ Photosynthesizing… (12s · ↓ 1.2k tokens · esc to interrupt)

────────────────────────────────────────────────────────────
>
────────────────────────────────────────────────────────────
";

#[test]
fn each_agents_approval_dialog_is_seen() {
    assert!(shows_dialog(CLAUDE_PERMISSION));
    assert!(shows_dialog(AGY_PERMISSION));
    assert!(shows_dialog(CODEX_APPROVAL));
    assert!(shows_dialog("Overwrite the file? (y/n)\n"));
}

#[test]
fn a_reply_that_asks_or_a_numbered_draft_is_not_a_dialog() {
    // The agent's own closing question has no options under it, and a draft
    // typed into the composer is one numbered line.
    assert!(!shows_dialog(CLAUDE_COMPOSER));
    assert!(!shows_dialog(CLAUDE_WORKING));
    assert!(!shows_dialog(""));
}

#[test]
fn a_dialog_scrolled_above_the_bottom_is_not_one() {
    let scrolled = format!(
        "{CLAUDE_PERMISSION}{}",
        "output line\n".repeat(BOTTOM_LINES)
    );
    assert!(!shows_dialog(&scrolled));
}

fn row(state: &str) -> PaneRow {
    PaneRow {
        pane_id: "%7".into(),
        command: "agy".into(),
        state: state.into(),
        ..PaneRow::default()
    }
}

#[test]
fn a_dialog_marks_the_pane_and_its_answer_unmarks_it() {
    let mut corrector = Corrector::default();
    // Antigravity has no hook for the prompt: the screen marks it.
    assert_eq!(
        corrector.correct(&row("working"), true),
        Some("needs-input")
    );
    assert_eq!(corrector.correct(&row("needs-input"), true), None);
    // Answered: the dialog is gone and the tool runs.
    assert_eq!(
        corrector.correct(&row("needs-input"), false),
        Some("working")
    );
    assert_eq!(corrector.correct(&row("working"), false), None);
}

#[test]
fn a_needs_input_the_screen_never_backed_is_left_to_the_hooks() {
    let mut corrector = Corrector::default();
    // An MCP elicitation, say: a dialog the screen does not know.
    assert_eq!(corrector.correct(&row("needs-input"), false), None);
    // A send's question holds the pane whatever the screen shows.
    let asking = PaneRow {
        asking: true,
        ..row("needs-input")
    };
    assert_eq!(corrector.correct(&asking, true), None);
    assert_eq!(corrector.correct(&asking, false), None);
    // An error or a cleared pane is the hooks' to change.
    assert_eq!(corrector.correct(&row("error"), true), None);
}

/// The screen rules read the same agents: a state is corrected here or
/// changed there, by whether something else declared it, never both.
#[test]
fn a_state_belongs_to_the_rules_or_to_whoever_declared_it() {
    let ruled = PaneRow {
        rules_state: "working".into(),
        ..row("working")
    };
    assert!(ruled.state_is_the_rules() && !ruled.state_is_declared());
    let declared = PaneRow {
        rules_state: "idle".into(),
        ..row("working")
    };
    assert!(declared.state_is_declared() && !declared.state_is_the_rules());
    assert!(!row("").state_is_declared() && !row("").state_is_the_rules());
}

#[test]
fn the_agents_are_known_by_their_process_names() {
    assert!(is_agent("claude") && is_agent("antigravity") && is_agent("2.1.30"));
    assert!(!is_agent("zsh"));
}

/// Claude Code mid-turn, its spinner's timer at `secs`: the spinner turns
/// and the timer ticks, so no two reads 1.5 s apart are the same.
fn claude_running(secs: u32) -> String {
    let glyph = ['✻', '✽', '✶', '✳'][secs as usize % 4];
    format!(
        "\
● Bash(cargo test --workspace)
  ⎿  Running…

{glyph} Percolating… ({secs}s · ↓ 3.4k tokens · thought for 2s)

────────────────────────────────────────────────────────────
>
────────────────────────────────────────────────────────────
  ? for shortcuts
"
    )
}

/// The same turn after Esc: no hook fires, and the screen stops.
const CLAUDE_INTERRUPTED: &str = "\
● Bash(cargo test --workspace)
  ⎿  Interrupted · What should Claude do instead?

────────────────────────────────────────────────────────────
>
────────────────────────────────────────────────────────────
  ? for shortcuts
";

fn claude(state: &str) -> PaneRow {
    PaneRow {
        command: "2.1.30".into(),
        ..row(state)
    }
}

/// What the corrector makes of each read of a pane's screen.
fn settled(
    corrector: &mut Corrector,
    pane: &PaneRow,
    screens: &[&str],
) -> Vec<Option<&'static str>> {
    screens
        .iter()
        .map(|screen| corrector.settle(pane, screen))
        .collect()
}

#[test]
fn a_claude_turn_cancelled_with_esc_goes_idle_once_its_screen_holds_still() {
    let mut corrector = Corrector::default();
    let running: Vec<String> = (10..14).map(claude_running).collect();
    let running: Vec<&str> = running.iter().map(String::as_str).collect();
    assert_eq!(
        settled(&mut corrector, &claude("working"), &running),
        [None; 4]
    );
    assert_eq!(
        settled(&mut corrector, &claude("working"), &[CLAUDE_INTERRUPTED; 4]),
        [None, None, None, Some("idle")]
    );
}

#[test]
fn a_running_claude_turn_is_never_settled() {
    let mut corrector = Corrector::default();
    let ticking: Vec<String> = (0..40).map(claude_running).collect();
    for screen in &ticking {
        assert_eq!(corrector.settle(&claude("working"), screen), None);
    }
    // A version that prints the hint holds the turn even on a still screen.
    for _ in 0..10 {
        assert_eq!(corrector.settle(&claude("working"), CLAUDE_WORKING), None);
    }
}

#[test]
fn only_a_working_claude_pane_is_settled_and_a_hook_resets_the_count() {
    let mut corrector = Corrector::default();
    let still = [CLAUDE_INTERRUPTED; 6];
    // The hooks own every other state, and Codex has its own Interrupt hook.
    for state in ["idle", "needs-input", "error"] {
        assert_eq!(settled(&mut corrector, &claude(state), &still), [None; 6]);
    }
    let codex = PaneRow {
        command: "codex".into(),
        ..row("working")
    };
    assert_eq!(settled(&mut corrector, &codex, &still), [None; 6]);
    let asking = PaneRow {
        asking: true,
        ..claude("working")
    };
    assert_eq!(settled(&mut corrector, &asking, &still), [None; 6]);
    // A hook that leaves `working` between reads starts the count again.
    assert_eq!(
        settled(&mut corrector, &claude("working"), &still[..3]),
        [None; 3]
    );
    assert_eq!(corrector.settle(&claude("idle"), CLAUDE_INTERRUPTED), None);
    assert_eq!(
        settled(&mut corrector, &claude("working"), &still[..4]),
        [None, None, None, Some("idle")]
    );
}

#[test]
fn the_screens_write_holds_only_while_the_state_it_read_does() {
    assert_eq!(
        guarded_set("%7", "working", "idle"),
        [
            "if-shell",
            "-F",
            "-t",
            "%7",
            "#{==:#{@tmuxy-pane-state},working}",
            "set-option -p -t %7 @tmuxy-pane-state idle",
        ]
    );
}
