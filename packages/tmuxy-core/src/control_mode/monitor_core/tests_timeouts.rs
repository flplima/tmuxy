//! What a timed-out reply's warning says the link read after its command
//! went out (`heard_since`).

use super::replies::Heard;
use super::tests::{core, Core};
use super::*;

#[test]
fn a_timed_out_reply_counts_the_lines_read_since_its_command_went_out() {
    let (mut core, now) = core("app");
    core.link_read(LinkReads {
        lines: 10,
        last_at: Some(now),
    });
    let asked = core.command("display -p hi", Some("caller"), now);
    let id = asked.reply_id().expect("a caller's command is wrapped");
    let later = now + Duration::from_secs(1);
    core.link_read(LinkReads {
        lines: 14,
        last_at: Some(later),
    });
    let (_, _, lines_at) = core.replies[&id];
    assert_eq!(lines_at, 10);
    assert_eq!(
        core.heard_since(lines_at, now + REPLY_TIMEOUT),
        Some(Heard {
            lines: 4,
            last_line_ago: Some(REPLY_TIMEOUT - Duration::from_secs(1)),
        })
    );
    assert!(core
        .tick(now + REPLY_TIMEOUT)
        .iter()
        .any(|a| matches!(a, Action::Answer("caller", reply) if reply.error.is_some())));
    assert!(core.replies.is_empty());
}

#[test]
fn a_host_that_does_not_count_says_nothing_of_lines() {
    let (mut core, now) = core("app");
    let asked = core.command("display -p hi", Some("caller"), now);
    let id = asked.reply_id().expect("a caller's command is wrapped");
    let (_, _, lines_at) = core.replies[&id];
    assert_eq!(core.heard_since(lines_at, now + REPLY_TIMEOUT), None);
}

/// A link that stops answering though it never closed (tmux holding the
/// control client's queue behind a prompt, a reader that stopped) is dead
/// once a reply times out with nothing read for `SILENT_LINK_LIMIT`. A tmux
/// that takes a while over one command (a long capture), and a link whose
/// lines keep coming while its replies run late, are alive.
#[test]
fn a_link_is_dead_only_after_a_long_silence_with_a_reply_timed_out() {
    let (mut core, start) = core("app");
    let at = |secs: u64| start + Duration::from_secs(secs);
    let heard = |core: &mut Core, lines: u64, secs: u64| {
        core.link_read(LinkReads {
            lines,
            last_at: Some(at(secs)),
        })
    };

    heard(&mut core, 10, 0);
    core.command("capture-pane -p -S -", Some("capture"), at(0));
    core.tick(at(5));
    core.command("display -p hi", Some("caller"), at(9));
    core.tick(at(14));
    heard(&mut core, 500, 15);
    assert_eq!(
        core.link_silent_for(),
        None,
        "a slow capture killed the link"
    );

    for secs in (20..80).step_by(5) {
        core.command("display -p hi", Some("caller"), at(secs));
        heard(&mut core, 500 + secs, secs + 4);
        core.tick(at(secs + 5));
    }
    assert_eq!(core.link_silent_for(), None, "a slow but steady link died");

    // The last line came at 79 s.
    core.command("display -p hi", Some("caller"), at(90));
    core.tick(at(95));
    assert_eq!(core.link_silent_for(), None);
    core.command("display -p hi", Some("caller"), at(100));
    core.tick(at(105));
    assert_eq!(core.link_silent_for(), Some(at(105) - at(79)));
}
