use super::clients::schedule_idle_monitor_cleanup;
use super::monitor::ServerHost;
use super::tests_sessions::session_with_fake_monitor;
use super::*;
use tmuxy_core::host::{self, Attempt, GaveUp, Host};

/// Idle guards pile up: `ensure_session` schedules a 5 s one while the
/// session has no client yet, and the first client's reload schedules a 2 s
/// one when it leaves. The older guard fired inside the newer one's grace
/// and removed the session, so the reload's stream came back to a fresh
/// entry, a second monitor, and a full resync. A guard a client has outrun
/// leaves the session to the guard scheduled after that client left.
#[tokio::test(start_paused = true)]
async fn a_reload_inside_an_older_guards_grace_is_not_cut_short_by_it() {
    let state = Arc::new(AppState::default());
    session_with_fake_monitor(&state, "s").await;
    state
        .sessions
        .write()
        .await
        .get_mut("s")
        .unwrap()
        .connections
        .clear();
    schedule_idle_monitor_cleanup(&state, "s", std::time::Duration::from_millis(50)).await;

    // A client arrives, and reloads: gone again for a moment, with the
    // reload's own grace period ahead of it.
    state
        .sessions
        .write()
        .await
        .get_mut("s")
        .unwrap()
        .register(1);
    cleanup_connection(&state, "s", 1).await;

    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let sessions = state.sessions.read().await;
    let conns = sessions
        .get("s")
        .expect("the older guard removed the session inside the reload's grace");
    assert!(conns.runtime.tx_now().is_some());
}

/// An agent on `/mcp` holds no stream between its calls. The guard a
/// leaving browser schedules must not stop the monitor under an agent that
/// called a moment ago — the next call would wait for a fresh attach — and
/// must still stop it once the agent's hold has run out, so a client that
/// went away does not keep a control-mode client attached forever.
#[tokio::test(start_paused = true)]
async fn an_agents_hold_outlasts_the_grace_and_then_ends() {
    let state = Arc::new(AppState::default());
    session_with_fake_monitor(&state, "s").await;
    {
        let mut sessions = state.sessions.write().await;
        let conns = sessions.get_mut("s").unwrap();
        conns.connections.clear();
        conns.agent_hold_until = Some(tokio::time::Instant::now() + Duration::from_millis(400));
    }
    schedule_idle_monitor_cleanup(&state, "s", Duration::from_millis(50)).await;

    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(
        state.sessions.read().await.contains_key("s"),
        "the grace stopped a monitor an agent still holds"
    );

    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(
        !state.sessions.read().await.contains_key("s"),
        "the monitor outlived the agent's hold"
    );
}

/// The idle guard removes a session's entry by name and shuts its monitor's
/// connection. A stream that opens before that monitor's loop goes round
/// again makes a new entry of the same name, with a monitor of its own. The
/// old loop found that entry watched and attached again, and no entry held
/// its runtime, so no later guard could stop it. An old loop stops at
/// whichever step meets the new entry, and leaves the entry to its monitor.
#[tokio::test]
async fn an_old_monitor_leaves_a_new_entry_of_its_name_to_the_new_monitor() {
    let state = Arc::new(AppState::default());
    session_with_fake_monitor(&state, "s").await;
    let mut old = ServerHost {
        config: host::monitor_config("s", false),
        runtime: SessionConnections::new("s", &state).runtime,
        session: "s".to_string(),
        state: Arc::clone(&state),
        first_connect: false,
    };

    assert!(
        !old.connected().await,
        "the old monitor took the new stream's entry for its own"
    );
    // After `connected`: an old loop that went on from here would ask tmux
    // whether the session exists.
    assert!(
        matches!(old.before_attempt(true).await, Attempt::Stop),
        "the old monitor went round again on the new stream's entry"
    );
    assert!(matches!(
        old.gave_up("lost".to_string()).await,
        GaveUp::Stop
    ));

    let sessions = state.sessions.read().await;
    let entry = sessions
        .get("s")
        .expect("the old monitor removed the new stream's entry");
    assert!(entry.runtime.tx_now().is_some());
}
