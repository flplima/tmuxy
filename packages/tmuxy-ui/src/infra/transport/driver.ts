import type { BackendCall } from '../../domain/backendCalls';
import type { PaneId } from '../../domain/ids';
import type { EventHub } from '../eventHub';
import type { DriverEvent, TransportEvent } from './events';
import type { StateSequencer } from './stateSequencer';

/**
 * What a driver answers for a capability its backend lacks, and why. Every
 * member of `TransportDriver` is required, so a new driver (a second host
 * re-implementing the contract) cannot leave one out by omission: it either
 * implements it or says here that it does not.
 */
export class Unsupported {
  readonly _tag = 'Unsupported';
  constructor(readonly reason: string) {}
}

export const isUnsupported = (value: unknown): value is Unsupported => value instanceof Unsupported;

/**
 * A transport driver: the Promise-shaped machinery that moves bytes to one
 * backend and back (an SSE stream and POSTs, Tauri IPC, an in-browser
 * engine). It knows how to reach its host, not what the calls mean: the
 * `TmuxTransport` service holds the vocabulary, the serial lane, the key
 * batching and the decoding, and nothing outside `infra/transport` talks to
 * a driver.
 */
export interface TransportDriver<E extends DriverEvent = TransportEvent> {
  /** Every event the backend pushes, in arrival order. */
  readonly events: EventHub<E>;
  connect(): Promise<void>;
  disconnect(): void;
  /**
   * Hand `call` to the backend and resolve with its raw answer; reject with
   * the backend's `{ error, kind }` when it refuses. `actionId` correlates
   * the request in the trace (docs/TRACING.md), where the link can carry it.
   * `ordered` marks a call the command lane issued to a driver that
   * `ordersSends`: it must reach the backend after every ordered call
   * before it, though none of them has been answered yet.
   */
  send(call: BackendCall, actionId?: string, ordered?: boolean): Promise<unknown>;
  /**
   * Point the connection at another session, where that is the driver's to
   * do (the web's URL). `Unsupported` where the one client moves instead:
   * the service then sends `switch-client` (the desktop).
   */
  switchSession(sessionName: string): Promise<void> | Unsupported;
  /**
   * Retry a dropped connection now instead of at the next backoff tick. For
   * transports that reconnect on a schedule; a no-op while connected.
   * `Unsupported` where nothing reconnects on a schedule.
   */
  reconnectNow(): void | Unsupported;
  /**
   * True when the adapter is attached to a real tmux server whose sessions can
   * be enumerated (`list-windows -a` across every session) — the web
   * `HttpAdapter` and the desktop Tauri adapter. False on the single-session
   * in-browser sandboxes (demo, v86), where the sidebar's sessions poll would
   * be pointless churn. Gates the `serversActor` poll.
   */
  readonly enumeratesSessions: boolean;
  /**
   * Whether the host keeps a list of saved servers this client can move
   * between (`list_servers`, `connect_server`): the desktop's. A web client
   * always uses the socket it was launched on, and its server refuses those
   * calls, so it is never asked them.
   */
  readonly switchesServers: boolean;
  /**
   * Whether the lane's calls reach the backend in the order `send` is
   * called, whatever each one waits for: an in-browser engine writes each to
   * its one line before it awaits the answer, and the web numbers each POST
   * for the server to run in that order (S7 in docs/INVARIANTS.md). The lane
   * then sends the next at once instead of after the previous answer, which
   * would put every op behind the round trip of the one before: over a link
   * of 170 ms that is six keystrokes a second, however fast they are typed.
   * False for Tauri, whose host runs each IPC call as its own task.
   */
  readonly ordersSends: boolean;
  /**
   * Whether `set_client_size` may reach the backend while `connect()` is
   * still running: the in-browser guest, which boots for a second and more
   * and attaches its tmux client at the size it was last given. Elsewhere a
   * backend is sent nothing before it is connected, and hears the size with
   * the first state's fetch.
   */
  readonly takesSizeWhileConnecting: boolean;
  /**
   * Whether `query_tmux` reaches a tmux: the one way to READ from it, since
   * `run_tmux_command` is fire-and-forget and resolves null on every
   * transport. False on the stories' recorded fixtures.
   */
  readonly answersQueries: boolean;
  /**
   * Stage a `preview` pane's composed page and resolve with the URL its frame
   * loads it from — a route on the web, the `tmuxypreview:` scheme on the
   * desktop — where it is served under the page's own sandboxing policy
   * (`tmuxy_core::preview`). Each call's URL is new, so the frame reloads.
   * `Unsupported` on v86, which has no server to stage it on.
   */
  stagePreview(paneId: PaneId, html: string): Promise<string> | Unsupported;
  /**
   * Ship the client tracer's batch through the driver's own sink (the web's
   * `/trace`, which outlives a closing page); `Unsupported` sends it as
   * `record_trace` instead.
   */
  shipTrace(events: Record<string, unknown>[]): void | Unsupported;
}

/**
 * A driver whose backend streams a full state then deltas (HTTP, Tauri): it
 * emits each payload raw and keeps the sequencer the stream stage applies
 * them with, telling it when a connection opens or the session changes.
 */
export interface SequencedDriver extends TransportDriver<DriverEvent> {
  readonly sequencer: StateSequencer;
}
