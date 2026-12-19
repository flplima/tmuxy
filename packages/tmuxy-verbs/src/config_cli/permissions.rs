//! `tmuxy config permissions`: dry-run evaluation against `permissions.json`.

use std::path::Path;

use tmuxy_core::permissions::{self, Decision, Loaded};

use crate::cli_json::{self, Answer, EXIT_FAILED};

/// What the file holds, for `tmuxy config permissions` with no keys.
fn report_file(answer: &Answer, path: &Path, file: String, loaded: &Loaded) {
    match loaded {
        Loaded::Missing => answer.done(
            &[("file", file), ("exists", "false".into())],
            &format!(
                "No {}: a send into another pane asks, as it does without the file.",
                path.display()
            ),
        ),
        Loaded::Rules(rules) => {
            let (count, _) = rules.counts();
            let callers = rules.callers();
            let everyone = callers.contains(&permissions::ANY_CALLER);
            // A caller is named by what it says it is, so only `*` holds
            // for one that gives another name.
            let note = match (callers.is_empty(), everyone) {
                (true, _) => "It names no caller, so it binds nobody.".to_string(),
                (false, true) => format!("Sections: {}.", callers.join(", ")),
                (false, false) => format!(
                    "Sections: {}. There is no `*` section: a caller under another name is not bound, so a rule that must hold for everyone goes under `*`.",
                    callers.join(", ")
                ),
            };
            let names: Vec<String> = callers.iter().map(|c| cli_json::string(c)).collect();
            answer.done(
                &[
                    ("file", file),
                    ("exists", "true".into()),
                    ("rules", count.to_string()),
                    ("callers", format!("[{}]", names.join(","))),
                    ("bindsEveryone", everyone.to_string()),
                ],
                &format!("{}: {count} rule(s). {note}", path.display()),
            );
        }
        Loaded::Malformed(why) => answer.exit(
            EXIT_FAILED,
            &format!(
                "{} cannot be read as rules: {why}. Every send into another pane is refused until it is fixed or removed.",
                path.display()
            ),
        ),
    }
}

fn evaluate(
    loaded: &Loaded,
    callers: &[String],
    into: &str,
    paste: bool,
    keys: &[String],
) -> Decision {
    let callers: Vec<&str> = callers.iter().map(String::as_str).collect();
    let prepared: Vec<String>;
    let keys = if paste {
        prepared = crate::send_cli::prepare_paste_keys(keys)
            .into_iter()
            .collect();
        &prepared
    } else {
        keys
    };
    loaded.check_send(permissions::Send {
        callers: &callers,
        program: into,
        keys,
        paste,
    })
}

/// `tmuxy config permissions`: the file read as a send would read it, and
/// what it says. Exit 1 for a file that is not rules and for a send it
/// denies, so a script can tell either from the rest.
pub(super) fn check_permissions(
    answer: &Answer,
    callers: &[String],
    into: &str,
    paste: bool,
    keys: &[String],
) {
    // The file a send would read: the tmux server's, when one is running.
    let path = crate::permissions_file::path();
    let file = cli_json::string(&path.display().to_string());
    let loaded = Loaded::read(&path);
    if keys.is_empty() {
        return report_file(answer, &path, file, &loaded);
    }
    let decision = evaluate(&loaded, callers, into, paste, keys);
    let fields = [
        ("file", file),
        ("decision", cli_json::string(decision.word())),
        ("reason", cli_json::string(decision.reason())),
    ];
    if let Decision::Deny(_) = decision {
        std::process::exit(answer.fail_with(
            EXIT_FAILED,
            &format!("deny: {}", decision.reason()),
            &fields,
        ));
    }
    let note = match decision {
        Decision::Allow(_) => " (reported only: an allow rule skips no question in this version)",
        _ => "",
    };
    answer.done(
        &fields,
        &format!("{}: {}{note}", decision.word(), decision.reason()),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paste_multiple_words_evaluated_space_joined_like_real_paste() {
        let rules = permissions::Permissions::parse(r#"{"callers":{"*":{"deny":["Send(rm *)"]}}}"#)
            .unwrap();
        let loaded = Loaded::Rules(rules);
        let words: Vec<String> = ["rm", "-rf", "x"].into_iter().map(String::from).collect();
        let decision = evaluate(&loaded, &[], "sh", true, &words);
        assert!(
            matches!(decision, Decision::Deny(_)),
            "expected deny for pasted words, got {decision:?}"
        );
    }

    #[test]
    fn paste_strips_control_chars_before_matching_like_real_paste() {
        let rules = permissions::Permissions::parse(r#"{"callers":{"*":{"deny":["Send(rm *)"]}}}"#)
            .unwrap();
        let loaded = Loaded::Rules(rules);
        let words = vec!["r\x1bm".to_string(), "-rf".to_string(), "x".to_string()];
        let decision = evaluate(&loaded, &[], "sh", true, &words);
        assert!(
            matches!(decision, Decision::Deny(_)),
            "expected deny after stripping controls, got {decision:?}"
        );
    }
}
