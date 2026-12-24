use super::super::connection::session_creation_lock;
use super::super::monitor_core::CLIENTS_QUERY;
use super::*;

/// How long a shutdown may spend giving the windows back before it detaches
/// without: a quit never waits on a tmux that does not answer.
const RELEASE_TIMEOUT: Duration = Duration::from_secs(1);
/// How long a shutdown waits for the attach lock (`let_go`): a monitor of
/// this process attaching, or one of its group detaching.
const RELEASE_LOCK_WAIT: Duration = Duration::from_secs(2);

impl<C: ControlLink> TmuxMonitor<C> {
    /// Send a command a client asked for, with or without wanting its output
    /// (`MonitorCore::command` decides everything around it).
    async fn send_user_command<E: StateEmitter>(
        &mut self,
        emitter: &E,
        rs: &mut RunState,
        command: &str,
        reply: Option<Caller>,
    ) -> bool {
        debug!(
            command = %crate::trace::redact_command(command),
            wants_reply = reply.is_some(),
            "processing user command"
        );
        let outgoing = self.core.command(command, reply, Instant::now());
        if let Err(e) = self.connection.send_commands(&outgoing.lines).await {
            let actions = self.core.not_sent(&outgoing, &e.to_string());
            return self.dispatch(emitter, rs, actions).await;
        }
        trace!(cmd = %command, "sent command via control mode");
        // What tmux leaves unannounced (`tmux_compat::SILENT_COMMANDS`) would
        // otherwise reach the clients on the next event or the idle heartbeat
        // — seconds later. Re-listed right behind the command.
        if !outgoing.relists.is_empty() {
            let relists = Action::Send(outgoing.relists);
            return self.dispatch(emitter, rs, vec![relists]).await;
        }
        true
    }

    /// Hand every waiting `GetState` the aggregator's state, once it describes
    /// the session in full (`StateAggregator::initial_state_ready`).
    pub(super) fn answer_state_requests(&mut self) {
        if self.pending_state_requests.is_empty() || !self.core.aggregator().initial_state_ready() {
            return;
        }
        let state = self.core.aggregator_mut().to_client_state();
        for reply in self.pending_state_requests.drain(..) {
            let _ = reply.send(state.clone());
        }
    }

    /// `false` stops the loop.
    pub(super) async fn on_command<E: StateEmitter>(
        &mut self,
        emitter: &E,
        rs: &mut RunState,
        cmd: Option<MonitorCommand>,
    ) -> bool {
        trace!(?cmd, "received monitor command");
        match cmd {
            Some(MonitorCommand::ResizeWindow { cols, rows }) => {
                debug!(cols, rows, "processing ResizeWindow");
                let actions = self.core.set_client_size(cols, rows);
                self.dispatch(emitter, rs, actions).await
            }
            Some(MonitorCommand::RunCommand { command }) => {
                self.send_user_command(emitter, rs, &command, None).await
            }
            Some(MonitorCommand::RunCommandWithReply { command, reply }) => {
                self.send_user_command(emitter, rs, &command, Some(reply))
                    .await
            }
            Some(MonitorCommand::GetState { reply }) => {
                self.pending_state_requests.push(reply);
                self.answer_state_requests();
                true
            }
            Some(MonitorCommand::Shutdown) => {
                info!("received shutdown command, gracefully closing");
                self.let_go(emitter, rs).await;
                false
            }
            None => {
                warn!("command channel closed, stopping");
                false
            }
        }
    }

    /// End the connection for good: the session's windows given back to
    /// tmux first (M19), when no other control client shows the session
    /// (`MonitorCore::release_commands`), then the detach. Only a deliberate
    /// shutdown runs it; a lost or silent link ends without, since the host
    /// connects again.
    ///
    /// Under the attach lock, the detach included: a monitor of this process
    /// that attaches meanwhile is either listed (and the release skipped) or
    /// attaches after, and sets every window up again; and of the desktop's
    /// windows quitting together, each sees the ones before it gone, so the
    /// last one releases. A lock not had in [`RELEASE_LOCK_WAIT`] detaches
    /// without the release.
    async fn let_go<E: StateEmitter>(&mut self, emitter: &E, rs: &mut RunState) {
        let attaching = tokio::time::timeout(RELEASE_LOCK_WAIT, session_creation_lock()).await;
        if attaching.is_err() {
            warn!("another attach holds the lock: detaching with the windows as they are");
        } else if tokio::time::timeout(RELEASE_TIMEOUT, self.release_windows(emitter, rs))
            .await
            .is_err()
        {
            warn!("tmux did not answer in time: detaching with the windows as they are");
        }
        self.connection.graceful_close().await;
        drop(attaching);
    }

    async fn release_windows<E: StateEmitter>(&mut self, emitter: &E, rs: &mut RunState) {
        let Some(clients) = self.ask(emitter, rs, CLIENTS_QUERY).await else {
            return;
        };
        let lines = self.core.release_commands(&clients);
        if lines.is_empty() {
            return;
        }
        info!(windows = lines.len(), "giving the windows back to tmux");
        if let Err(e) = self.connection.send_commands(&lines).await {
            warn!(error = %e, "could not give the windows back");
        }
    }

    /// `command`'s output, the events that arrive before it run as the loop
    /// runs them; `None` on a refusal or once the link ends.
    async fn ask<E: StateEmitter>(
        &mut self,
        emitter: &E,
        rs: &mut RunState,
        command: &str,
    ) -> Option<String> {
        let (caller, mut reply) = oneshot::channel();
        let outgoing = self.core.command(command, Some(caller), Instant::now());
        self.connection.send_commands(&outgoing.lines).await.ok()?;
        loop {
            tokio::select! {
                biased;
                answer = &mut reply => return answer.ok()?.into_result().ok(),
                event = self.connection.recv() => {
                    let actions = self.core.step(event?, Instant::now());
                    if !self.dispatch(emitter, rs, actions).await {
                        return None;
                    }
                }
            }
        }
    }
}
