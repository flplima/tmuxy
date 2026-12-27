/**
 * What the device pages (`?device=`) share: a session followed without a model
 * of it. The event stream keeps the session's monitor alive and says when
 * something changed; each change is answered by asking for the whole state
 * (`get_initial_state`), at most once per `redrawMs`.
 */
import { toClientState, type ClientState } from '../domain/client';
import { ConnectionInfo, MessageFrame } from '../domain/wire';
import { buildEndpointUrl, getSessionFromUrl } from '../infra/transport/endpoint';
import { decodeEvent, decodeStateForListener } from '../infra/transport/wireDecode';

/** How long to wait before reopening a stream the server closed. */
const RETRY_MS = 3000;

const decodeConnectionInfo = decodeEvent(ConnectionInfo, 'connection-info');
const decodeTmuxError = decodeEvent(MessageFrame, 'tmux-error');

export interface LiveSessionOptions {
  /** The least time between two states. */
  readonly redrawMs: number;
  readonly onState: (state: ClientState) => void;
  /** A word on the connection, or what went wrong; `''` when all is well. */
  readonly onStatus: (text: string) => void;
  /** The stream is open and commands carry its connection id. */
  readonly onConnected: () => void;
}

export interface LiveSession {
  readonly connect: () => void;
  readonly isConnected: () => boolean;
  /** Ask for the state again, once `redrawMs` has passed since the last. */
  readonly scheduleRefresh: () => void;
  readonly command: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

type Command = LiveSession['command'];

/** Asks for the whole state when told to, once per `redrawMs` at most. */
function createRefresher(command: Command, options: LiveSessionOptions): () => void {
  let fetching = false;
  let pending = false;
  let lastDraw = 0;
  let timer: number | undefined;

  /** Fetch the whole state; coalesces requests that arrive meanwhile. */
  async function refresh(): Promise<void> {
    if (fetching) {
      pending = true;
      return;
    }
    fetching = true;
    try {
      const state = decodeStateForListener(await command('get_initial_state'));
      if (state) options.onState(toClientState(state));
      options.onStatus('');
    } catch (e) {
      options.onStatus(String(e));
    } finally {
      fetching = false;
      lastDraw = Date.now();
      if (pending) {
        pending = false;
        schedule();
      }
    }
  }

  function schedule(): void {
    if (timer !== undefined) return;
    const wait = Math.max(0, lastDraw + options.redrawMs - Date.now());
    timer = window.setTimeout(() => {
      timer = undefined;
      void refresh();
    }, wait);
  }

  return schedule;
}

export function createLiveSession(options: LiveSessionOptions): LiveSession {
  const session = getSessionFromUrl();
  let connectionId: number | null = null;
  let source: EventSource | null = null;

  const command: Command = async (cmd, args = {}) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (connectionId !== null) headers['X-Connection-Id'] = String(connectionId);
    const response = await fetch(buildEndpointUrl('/commands', session), {
      method: 'POST',
      headers,
      body: JSON.stringify({ cmd, args }),
    });
    const body = (await response.json()) as { result?: unknown; error?: string };
    if (body.error !== undefined) throw new Error(body.error);
    return body.result;
  };
  const scheduleRefresh = createRefresher(command, options);

  async function connect(): Promise<void> {
    source?.close();
    connectionId = null;
    options.onStatus('Connecting…');
    try {
      await command('ensure_session');
    } catch (e) {
      options.onStatus(String(e));
      window.setTimeout(() => void connect(), RETRY_MS);
      return;
    }
    const events = new EventSource(buildEndpointUrl('/events', session));
    source = events;
    events.addEventListener('connection-info', (event) => {
      const info = decodeConnectionInfo(JSON.parse((event as MessageEvent).data).data);
      if (!info) return;
      connectionId = info.connection_id;
      options.onConnected();
    });
    events.addEventListener('state-update', scheduleRefresh);
    events.addEventListener('tmux-error', (event) => {
      const frame = decodeTmuxError(JSON.parse((event as MessageEvent).data).data);
      if (frame) options.onStatus(frame.message);
    });
    events.onerror = () => {
      options.onStatus('Reconnecting…');
      // A closed stream is not retried by the browser: the session may be gone.
      if (events.readyState === EventSource.CLOSED) {
        window.setTimeout(() => void connect(), RETRY_MS);
      }
    };
  }

  return {
    connect: () => void connect(),
    isConnected: () => connectionId !== null,
    scheduleRefresh,
    command,
  };
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
