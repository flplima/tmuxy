//! The size the session is given: every client's viewport, and the
//! `@tmuxy-size` policy that picks one from them.

use std::collections::HashMap;

use super::SessionRuntime;
use crate::client_size::SizePolicy;
use crate::control_mode::MonitorCommand;
use crate::host::ClientId;

#[derive(Default)]
pub(super) struct Sizes {
    clients: HashMap<ClientId, (u32, u32)>,
    /// The client used last (a command or a new size): whose viewport a
    /// `latest` session takes.
    latest: Option<ClientId>,
    /// `@tmuxy-size`, as the config last said it; `None` until it is first
    /// read. No size is picked before: a guess would resize every tab, and
    /// the programs in them, to a size the config then takes back.
    policy: Option<SizePolicy>,
    /// The size last delivered to the monitor, so the same size is not asked
    /// for twice — which stops a feedback loop between clients of different
    /// sizes. Cleared when the connection ends: the next attach starts at the
    /// control-mode PTY's size.
    pub(super) sent: Option<(u32, u32)>,
}

impl Sizes {
    fn size(&self) -> Option<(u32, u32)> {
        let latest = self.latest.and_then(|id| self.clients.get(&id).copied());
        self.policy?.resolve(self.clients.values().copied(), latest)
    }
}

impl SessionRuntime {
    pub(super) fn lock_sizes(&self) -> std::sync::MutexGuard<'_, Sizes> {
        self.sizes.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The size the session should be, by its `@tmuxy-size` over every
    /// client's viewport; `None` while none has reported and the size is not
    /// fixed, and before the policy is read. What a freshly created window is
    /// sized to, too.
    pub fn size(&self) -> Option<(u32, u32)> {
        self.lock_sizes().size()
    }

    /// The size last delivered to tmux, which a client's first state waits
    /// to agree with (`initial_state_for_size`).
    pub fn sent_size(&self) -> Option<(u32, u32)> {
        self.lock_sizes().sent
    }

    /// A client's viewport. A size smaller than the floor is taken at the
    /// floor (`clamp_client_size`); a zero is no report at all. Only a new
    /// size is a use of the client: one whose grid is not its own size
    /// reports the same one again on every update, and counting that made
    /// two clients take a `latest` session from each other on every frame.
    pub async fn set_client_size(&self, client: ClientId, cols: u32, rows: u32) {
        if cols == 0 || rows == 0 {
            return;
        }
        let size = crate::client_size::clamp_client_size(cols, rows);
        {
            let mut sizes = self.lock_sizes();
            if sizes.clients.insert(client, size) != Some(size) {
                sizes.latest = Some(client);
            }
        }
        self.learn_size_policy().await;
        self.apply_size().await;
    }

    /// A client sent a command: it is the one used last. Under `latest` that
    /// moves the session to its viewport.
    pub async fn note_activity(&self, client: ClientId) {
        let follow = {
            let mut sizes = self.lock_sizes();
            if sizes.latest == Some(client) || !sizes.clients.contains_key(&client) {
                return;
            }
            sizes.latest = Some(client);
            sizes.policy == Some(SizePolicy::Latest)
        };
        if follow {
            self.apply_size().await;
        }
    }

    /// The client used last (a command or a new size), while it is still
    /// connected: the one a pane's request to open a URL goes to.
    pub fn latest_client(&self) -> Option<ClientId> {
        self.lock_sizes().latest
    }

    /// Whether any client has said its size and not left: the layout's
    /// `exec` items run only then.
    pub fn has_clients(&self) -> bool {
        !self.lock_sizes().clients.is_empty()
    }

    pub async fn client_left(&self, client: ClientId) {
        let had_size = {
            let mut sizes = self.lock_sizes();
            if sizes.latest == Some(client) {
                sizes.latest = None;
            }
            sizes.clients.remove(&client).is_some()
        };
        if had_size {
            self.apply_size().await;
        }
    }

    pub(super) async fn set_size_policy(&self, policy: SizePolicy) {
        let changed = {
            let mut sizes = self.lock_sizes();
            sizes.policy.replace(policy) != Some(policy)
        };
        if changed {
            tracing::debug!(session = %self.session(), ?policy, "size policy changed");
            self.apply_size().await;
        }
    }

    /// Read the size policy if nothing has yet, and size the session by it.
    /// tmux answers after the config the attach sourced. A live monitor that
    /// cannot answer leaves the default, so the session is still sized; one
    /// that went away leaves it to the next connection.
    pub(super) async fn learn_size_policy(&self) {
        let unread = || self.lock_sizes().policy.is_none();
        let Some(tx) = self.tx_now().filter(|_| unread()) else {
            return;
        };
        let policy = match crate::theme::read_size_policy(&tx).await {
            Ok(policy) => policy,
            Err(e) => {
                tracing::warn!(session = %self.session(), error = %e, "could not read the size policy");
                if self.tx_now().is_none() {
                    return;
                }
                SizePolicy::default()
            }
        };
        if unread() {
            self.set_size_policy(policy).await;
        }
    }

    /// Resize tmux to the size the policy picks, unless that is what was
    /// delivered last. A size is recorded as delivered only once the monitor
    /// took it: with no monitor yet the next report must be able to try
    /// again, or the client's size never arrives and the window stays at the
    /// control-mode PTY's 200x50 while the client draws 41 columns.
    pub(super) async fn apply_size(&self) {
        let Some(size) = ({
            let sizes = self.lock_sizes();
            sizes.size().filter(|size| sizes.sent != Some(*size))
        }) else {
            return;
        };
        let Some(tx) = self.tx_now() else {
            tracing::debug!(session = %self.session(), "no monitor yet, the size waits for the next report");
            return;
        };
        let (cols, rows) = size;
        match tx.send(MonitorCommand::ResizeWindow { cols, rows }).await {
            Ok(()) => self.lock_sizes().sent = Some(size),
            Err(e) => {
                tracing::warn!(session = %self.session(), error = %e, "monitor channel closed, resize not sent")
            }
        }
    }
}
