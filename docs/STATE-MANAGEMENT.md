# State Management

This document describes how state is managed on both the frontend (React + XState) and the backend (Rust), and how they stay synchronized.

## Overview

State flows unidirectionally from tmux through the Rust backend to the browser frontend:

```
tmux server → ControlModeConnection → StateAggregator → StateEmitter → Frontend XState
```

The backend maintains the **authoritative** tmux state. The frontend maintains a **derived** copy with additional client-only state (copy mode, drag, resize, animations, UI preferences). The delta protocol keeps them synchronized.

---

## Backend State (Rust)

The backend is the **authoritative** owner of tmux state. Everything below is a layer that exists to make that ownership testable, resilient, and shareable across multiple clients. Component shape and field-by-field details live in the source — this section describes **roles and contracts**.

### AppState

Top-level server state. Holds the per-session connection map, structured-shutdown handles (`JoinSet` + `CancellationToken`), and the shared image store. Handlers reach tmux through the session's monitor, never a subprocess.

See `tmuxy-server/src/state.rs`.

### SessionConnections

One per tmux session, shared by every client connected to that session. Owns the list of connected client IDs, each client's reported viewport size (for minimum-size computation), the channel to the session's `TmuxMonitor`, and the `SessionBroadcast` — a broadcast sender plus a ring-buffer + monotonic sequence id used for SSE `Last-Event-Id` resync (see [DATA-FLOW.md](DATA-FLOW.md)).

Same file as `AppState`.

### MonitorCore — the client, sans-IO

Everything a control-mode client does between what tmux sends and what goes back, with no I/O and no clock of its own: the aggregator, the commands an attach sends (`attach_commands`: window sizing, the host's config, the enforced settings, flow control, the re-list, the subscriptions), a client's command on its way (`command`: settling for a script tagged to, the `run-shell` relay, failure reporting, the re-lists behind it), reply correlation and timeouts, window sizing to the client's viewport, a tab kept current when tmux makes a float or a sidebar current (`control_mode/monitor_core/current_window.rs`), and the timers (`tick` at `next_deadline`: the settling flush, the metadata re-list after output — not after a capture lands, an answer to the core's own read whose batch has just listed the panes —, the copy-mode poll, the idle heartbeat). A host feeds it events, commands, the viewport and the time, and runs the `Action`s it returns in order — `Send`, `Emit(class)`, `Notify`, `Answer`, `Ended`.

```
  tmux -CC ──events──► MonitorCore ──Send──────► tmux -CC
  client ───commands─►  (aggregator,  ──Emit(class)─► host's emission policy
  viewport, time ────►   replies,     ──Notify──────► the person, stores
                         timers)      ──Answer──────► the caller
```

Two hosts run it: the tokio `TmuxMonitor` and `tmuxy-wasm` (the in-browser guest). See `tmuxy-core/src/control_mode/monitor_core.rs`.

How the core's reads (the re-lists and pane captures that refresh its picture of tmux) reach tmux is a property of the host's link, `ReadPacing` (`control_mode/monitor_core/reads.rs`). The native monitor sends each read the moment it is asked for. The guest's link is an emulated UART into an emulated CPU, where a `list-panes` costs about as much to send as tmux's answer, so the wasm host paces them: one batch of reads is out at a time, closed by an empty reply-wrapped command, and what is asked for meanwhile (the re-lists of five windows opened at once, a re-list per title notification, the copy-mode poll due every 50 ms) is merged into one batch, each list and capture once, sent when tmux has answered the last. The attach's lists are the first batch, so what the first `%layout-change` and the lists ask for goes out together and each pane is captured once; a host's re-sync (`MonitorCore::resync`: a page's first frame unless the attach already was it, a resume, a session switch) goes at once as a batch of its own, since the host waits on a round trip behind it, and what is asked for meanwhile waits for both. A batch tmux does not answer within `REPLY_TIMEOUT` is given up on. Invariant M12.

### TmuxMonitor — the native host

Connects, waits on the control-mode link, its emission timers, the core's deadline and the command channel, and runs what the core says: one dispatcher (`control_mode/monitor/event_loop.rs`, `dispatch`), each action before the next (M1 in [INVARIANTS-MONITOR.md](INVARIANTS-MONITOR.md)). Its own policy is how state is emitted: output throttled under load and debounced otherwise, layout changes coalesced, everything else at once (`RunState`).

The reconnect loop re-creates the monitor on disconnect: one loop, `host::supervise` in `tmuxy-core/src/host/supervise.rs` (connect, serve, back off, give up after five failures in a row, restore a snapshot before a session is created, autosave while connected), with what differs per host — who may stop it, how a session is brought into being, what giving up means — behind the `Host` trait; the command channel it publishes, and how a command waits for it, are the session's `SessionRuntime`'s that `tmuxy-server/src/sse/monitor.rs` and `tmuxy-tauri-app/src/monitor.rs` each implement. The monitor reads the system clock and hands the core the instant; the core's and `RunState`'s tests drive time themselves, without a tmux.

The monitor is generic over its link to tmux (`ControlLink`): the real control-mode PTY in production, a scripted one in tests, which is how the order it puts commands on the wire is asserted without a tmux.

### MonitorCommand

The typed envelope external code uses to drive the monitor (resize the window, run a tmux command through control mode, gracefully shut down). See the enum in `control_mode/monitor.rs` (the desktop crate has a `monitor.rs` of its own, which is the host, not this); new variants get docblocks explaining _when_ you'd send them, since the variant name alone isn't usually enough.

### ControlModeConnection

Manages the `tmux -CC` subprocess and the stdin/stdout framing on top of it. Spawns the subprocess under a PTY (`pty_process`), runs a background parser task that converts stdout lines into `ControlModeEvent`s, and exposes `send_commands` for writes (a line each, one flush). `graceful_close()` always detaches with an empty line, which tmux applies to the sending client alone (a bare `detach-client` from a client whose session was just killed detaches another client), and waits — abrupt kills crash tmux 3.5a (see [TMUX.md](TMUX.md)).

See `tmuxy-core/src/control_mode/connection.rs`.

### StateAggregator — sans-IO state machine

The heart of the system. Consumes `ControlModeEvent`s and returns typed `SideEffect`s: `Send { batch, commands }` (wire-ready: a window's setup, its own reads, the re-list after a window add, a pane refresh with its captures, a flow-control resume), `Emit(class)`, `Notify(..)` (images, a clipboard write, a message) and `Reply { id, .. }`. Performs no I/O itself — every command it needs is built here, captures queued and markers placed, so a host only runs them.

This separation is what makes the aggregator testable without tokio: drive it with synthetic event sequences and assert on the returned effects. The settling mechanism (window-emission suppression during compound commands) lives here too, armed by the core for a script tagged to settle.

`step(event) -> StepResult` is the public entry point. `tick(now)` drives the time-based transitions: once `now` passes the settling deadline after a burst of structural events, it ends the settling window and returns one consolidated emission (or nothing, when no event arrived during it). `ChangeType` is the class a host's emission policy tells apart: output, layout, window, focus, other.

See `tmuxy-core/src/control_mode/state.rs` and the `SideEffect` enum's docblocks for the ordering invariants the runtime relies on.

### StateUpdate, TmuxState, TmuxDelta

The wire-shaped types the backend emits. `StateUpdate` is either a `Full` snapshot (initial sync, full resync) or a `Delta` (sequenced incremental change). The delta encoding distinguishes "no change" from "removed" so the frontend's reconciliation is unambiguous.

`StateUpdate` and `TmuxDelta` are `tmuxy-core/src/delta_types.rs`, `TmuxState` is `tmuxy-core/src/state_types.rs`. The TypeScript side is Effect Schemas in `tmuxy-ui/src/domain/wire.ts`; the TS types are derived from them and every update is decoded once where it enters the client.

### StateEmitter trait

The seam between the monitor and the host. One implementation, `SessionRuntime` (`tmuxy-core/src/host/runtime.rs`): it does the bookkeeping every host needs (the preview pages, the session's image store, the snapshot keeper, the clipboard cap, the plugin keys, bindings and theme after the initial sync) and turns each update into a `HostEvent` (`host/event.rs`) for its `Sink`:

- the web server's `BroadcastSink` (`tmuxy-server/src/state.rs`) — the session's `SessionBroadcast`, to every SSE client in the session.
- the desktop's `TauriSink` (`tmuxy-tauri-app/src/monitor/emitter.rs`) — Tauri events to the window's webview.

Adding a transport means writing a sink and its `Host` policy, nothing else.

### Settling, throttling, debouncing

Three timing policies the monitor applies on top of the aggregator's effects. All are about _when_ to flush state, not _what_ the state contains.

- **Settling** suppresses intermediate window/layout emissions while a script tagged to settle (`TMUXY_EFFECT=settle`, `tmux_compat::SETTLE_TAG`) runs its steps as separate tmux commands. A single command list (`splitw ; breakp ; set-option ...`) needs none: tmux sends its notifications after the whole list, and a window they announce is held back until listed (A16 in [INVARIANTS.md](INVARIANTS.md)). The aggregator owns the suppression flag and its deadline, disarmed by its `tick`; the monitor sleeps until `MonitorCore::next_deadline` to run it.
- **Adaptive throttling** caps state emissions during high-frequency output (rate-window hysteresis with a ~60fps ceiling) so terminal-output bursts don't drown the SSE channel. Below the threshold, output waits for 16ms of silence (100ms at most): that keeps a clear and the redraw after it in one frame, and it is the largest fixed share of a keystroke's echo.
- **Layout debounce** coalesces rapid layout changes (e.g., zoom-out cascades) into a single emission.

The tunables are constants in `control_mode/monitor/event_loop.rs` (only the throttle interval is a `MonitorConfig` field). The exact durations + thresholds drift as we tune for real workloads; the durable contract is "the aggregator is correct; the monitor decides cadence."

---

## Frontend State (XState)

### appMachine

The main state machine, defined in `tmuxy-ui/src/machines/app/appMachine.ts`. Five top-level states arranged as a connection lifecycle:

- **`connecting`** — Initial. Waiting for the backend handshake. Transitions to `idle` on `TMUX_CONNECTED`. A key typed or command sent meanwhile is held in `heldCommands` and replayed in order on `TMUX_CONNECTED`, ahead of anything typed after, to the active pane of the session the page attaches to (no pane is known yet: its `?session=`, named exactly, X8 in [INVARIANTS-CONNECTION.md](INVARIANTS-CONNECTION.md)): the page takes keys from its first frame, and they used to be dropped. All of it or none, and only while fresh: if more than 512 were typed, or the oldest was held more than 5 s (`HELD_MAX_AGE_MS`), nothing is sent (a line's tail could run as a command), and if the first connection fails (`reconnecting`, `disconnected`, `detached` on entry) everything held is dropped, so a later connection never runs a command the user gave up on. A notice says how many keys were dropped. Like every live state it ends in `disconnected` on `TMUX_FATAL`, handled at the machine root.
- **`idle`** — Live and operational. Handles all normal interactions. The "syncing" sub-flavor — connected, but with one or more optimistic ops in flight — is a derived flag (`tmuxStore.model.ops.length > 0`) surfaced to selectors; it does not gate any handlers, so the user never feels a perceptible mode change when an op is pending.
- **`reconnecting`** — The adapter detected the SSE/Tauri channel dropped and is retrying. Distinct from `connecting` so the UI keeps the last frame of the panes mounted, in view and usable: nothing covers them. Two sub-states: `quiet` for the first two seconds (`RECONNECT_NOTICE_DELAY_MS`), in which nothing is drawn, so a drop that heals at once — a Wi-Fi roam, a sleep/wake — is never seen; then `noticed`, which the snackbar corner renders as a card with a spinner, "Reconnecting…" and a "Retry now" (`tmuxy-ui/src/components/ReconnectNotice.tsx`). The card leaves on its own when the channel is back. Transitions to `idle` on `TMUX_RECONNECTED` (next live snapshot) or `disconnected` on `TMUX_FATAL`.
- **`detached`** — This client detached itself (`DETACH_CLIENT`, or tmux detached it): the stream is closed on purpose and nothing reconnects until the user does; `TMUX_CONNECTED` / `TMUX_RECONNECTED` bring it back to `idle` through the same actions a first connection and a reconnect run. tmux's `%exit` reason tells the two ways in apart: `detached…` is a detach and the session goes on running; anything else, no reason included, is the session ending (its last pane exited, or it was killed), which sets `sessionEnded`. The overlay then says so, the switcher drops that session, and a new session from it is the `SWITCH_SESSION` alone: on the web its attach creates the session.
- **`disconnected`** — Terminal. Backend gave up or an explicit disconnect happened. The `ConnectionOverlay` reads `fatalError` to show the one-line reason with a Retry button (a reload) and the command/error log behind a collapsed Details disclosure; the dead layout stays underneath as the blurred backdrop. No auto-recovery; an adapter-initiated `TMUX_RECONNECTING` is still accepted, so a server that comes back later can pull the UI out of this state.

Reconnection flow: the driver (`HttpAdapter` / `TauriAdapter`, under `tmuxy-ui/src/infra/transport/drivers/`) emits a `TransportEvent.Reconnection` with `reconnecting: true` (`infra/transport/events.ts`) on every drop, and every failed retry counts as one. `tmuxActor` reads it off the transport's stream and forwards it as `TMUX_RECONNECTING`; the machine transitions to `reconnecting`, and once there a further `TMUX_RECONNECTING` is the same outage and changes nothing, so the notice delay counts from the first drop and a shown notice stays shown while the retries fail. When the channel recovers the driver emits `reconnecting: false` → `TMUX_RECONNECTED` → back to `idle`. The notice's "Retry now" is `RECONNECT_NOW`, which the actor runs as the transport's `reconnectNow`, the driver abandoning its current wait. Pending optimistic ops carry across reconnection: the store's `applyServerSnapshot` runs against the first post-recovery full state and reconciles or rolls back each op (stale ops older than `OP_STALE_TIMEOUT_MS` are dropped in that same pass).

See [STATE-MANAGEMENT-ACTORS.md](STATE-MANAGEMENT-ACTORS.md) for these sections: Machine Context; Actors; Child Machines; How the app machine is split; Domain and infrastructure.

See [STATE-MANAGEMENT-UPDATES.md](STATE-MANAGEMENT-UPDATES.md) for these sections: Optimistic Updates — TmuxClientModel; Keystroke-routing contract; Errors and messages the user sees; React Integration; Pane enter/leave animations (component-local).

## How Backend and Frontend Stay in Sync

1. **Initial sync** — On connection, the frontend sends `get_initial_state` with viewport size. The backend answers with the monitor's own `TmuxState` (`MonitorCommand::GetState`, the same picture its `Full` broadcast carries), so a client that connects after that broadcast — the desktop webview always does, its monitor starts first — begins from a baseline the deltas agree with. The frontend starts from it only until the stream has delivered its own full state: after that the stream is the state, and a later answer only fills panes the stream has no content for yet (`adoptInitialState` in `domain/deltaProtocol.ts`), since the answer sits outside the delta sequence and putting it back would undo what the stream delivered since.

2. **Incremental updates** — The backend sends `TmuxDelta` updates with sequence numbers. The frontend merges these via `handleStateUpdate()` in `tmuxy-ui/src/domain/deltaProtocol.ts`. Only changed fields are transmitted.

3. **Sequence gaps** — If a delta arrives with an unexpected sequence number, the frontend requests a full resync. A full state and the `get_initial_state` answer carry the sequence number they were taken at (`seq` on `TmuxState`), so the delta right after either is checked the same way: a delta lost between a sync point and the next delta is a gap, never a delta merged over a hole.

4. **Optimistic reconciliation** — Every dispatched op stays in `TmuxClientModel.ops` until a server state update either matches it (the predicted real id appears in `committed`) or it stale-expires after `OP_STALE_TIMEOUT_MS`. Multiple in-flight ops are reconciled in dispatch order, each claiming its own real id so concurrent Split / NewWindow ops don't collide. On `TmuxError`, the store rolls the patch back immediately and surfaces `OpRejectedByTmux { stderr }` to the caller.

5. **Copy mode is client-side** — the `copyMode` slice owns per-pane `CopyModeState` (loaded scrollback `lines`, cursor, selection, scrollTop). Scrollback is fetched on demand from tmux (`FETCH_SCROLLBACK_CELLS` → `get_scrollback_cells` → `COPY_MODE_CHUNK_LOADED`) and rendered in a natively-scrolling container; vi keybindings (via `COPY_MODE_KEY` → `handleCopyModeKey`), cursor movement, mouse selection, and scroll position are all client-owned. The only backend interaction is entering/exiting tmux's copy mode for the `in_mode` flag and capturing history. See [COPY-MODE.md](COPY-MODE.md).

6. **Group state** — Pane-group membership is intrinsic to the pane: every member carries the same `@tmuxy-group-id` pane option, the visible member lives in the attached session and the hidden ones are parked in the `__tmuxy_stash` session (see [TMUX.md](TMUX.md) "Window Tags"). The backend enumerates both on state sync and emits hidden members as pane stubs carrying `group_id`. The frontend sends group mutations via `run-shell` commands that execute shell scripts in `packages/tmuxy-cli/bin/tmuxy/`.

## Related

- [ARCHITECTURE.md](ARCHITECTURE.md) — where each state layer sits in the system
- [DATA-FLOW.md](DATA-FLOW.md) — the delta protocol and transports these updates travel over
- [TMUX.md](TMUX.md) — control-mode routing and the `@tmuxy-*` tags the window state is built from
- [COPY-MODE.md](COPY-MODE.md) — the client-owned `copyMode` slice
- [INVARIANTS.md](INVARIANTS.md) — the promises the aggregator, the monitor and the client model make to each other, and what tests them
