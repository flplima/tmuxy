//! A preview over ssh: the pane is on another machine, and so is its file.

use crate::CommandError;

/// What a preview answers while the tmux it runs for is reached over ssh.
pub const REMOTE_PREVIEW: &str = "Preview needs a local tmux server: this pane is on a remote machine, and the file it names is there, not on this one.";

/// Refused while the tmux the caller runs for is reached over ssh: the pane
/// names a file on the remote machine, and reading the same path here would
/// show this machine's file, chosen by the remote, with the network the
/// remote's option grants. Asked in the caller's task, before any blocking
/// thread, which would not carry a window's own target.
pub(crate) fn refuse_remote() -> Result<(), CommandError> {
    if crate::session::ssh_target().is_some() {
        return Err(CommandError::forbidden(REMOTE_PREVIEW));
    }
    Ok(())
}
