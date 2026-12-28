use super::*;

/// A word added to a tmux command arrives whole: as itself when tmux is run
/// here, quoted for the remote login shell when it goes through ssh.
#[test]
fn a_word_added_to_a_tmux_command_is_quoted_only_over_ssh() {
    let argv = |over_ssh: bool| {
        let head = ["tmux".to_string(), "-u".to_string()];
        let mut cmd = TmuxCommand::new(&head, over_ssh);
        cmd.args(["list-sessions", "-F", "#{session_name}"])
            .arg("a;b c");
        cmd.get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        argv(false),
        ["-u", "list-sessions", "-F", "#{session_name}", "a;b c"]
    );
    assert_eq!(
        argv(true),
        ["-u", "list-sessions", "-F", "'#{session_name}'", "'a;b c'"]
    );
}
