//! What a command needs of the host that received it ([`HostCtx`]): the one
//! seam between [`super::command::handle`] and the web server or the desktop
//! app, each answering `unavailable` ([`not_here`]) for what it cannot do.
//! No method has a default: a host that re-implements the contract says what
//! it does for each one, so a capability is never dropped by omission.

use std::future::Future;

use super::{ClientId, SessionRuntime};
use crate::session::ConnectTarget;
use crate::CommandError;

/// What a command needs of the host that received it.
pub trait HostCtx: Sync {
    fn runtime(&self) -> &SessionRuntime;

    /// The client asking, when the host can vouch for it: the web only for a
    /// connection id whose stream is open, since a size kept for an id no
    /// stream owns would pin the session's size for every real client.
    fn client(&self) -> Option<ClientId>;

    /// Whether this host can point itself at another tmux server (the web
    /// server serves only the socket it was started on).
    fn switches_servers(&self) -> bool;

    /// Reconnect to `target` (only called when [`Self::switches_servers`]).
    fn connect(
        &self,
        target: ConnectTarget,
    ) -> impl Future<Output = Result<(), CommandError>> + Send;

    /// Detach this client, leaving the tmux server and every session running.
    fn detach(&self) -> impl Future<Output = Result<(), CommandError>> + Send;

    /// Hand a checked link to the system browser.
    fn open_url(&self, url: &str) -> Result<(), CommandError>;

    /// Hand a checked file to the system's opener.
    fn open_path(&self, path: &std::path::Path) -> Result<(), CommandError>;
}

/// A host's answer for what it cannot do: `unavailable`, naming it.
pub fn not_here(what: &str) -> CommandError {
    CommandError::unavailable(format!("{what} is not available here"))
}
