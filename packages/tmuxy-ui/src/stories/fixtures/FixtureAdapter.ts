/**
 * A transport driver that replays states recorded from real tmux
 * (`scripts/record-story-fixtures.mjs`), for Storybook.
 *
 * It imitates nothing. A story starts from one recorded state and names the
 * commands that move it to another: when the app sends a command matching a
 * transition, the state that transition names is emitted, as tmux's answer
 * would be. Any other command is accepted and changes nothing — a story that
 * waits on its effect has to script it, which is the point: what a story
 * shows is always a screen tmux really drew.
 *
 * The app's other calls (themes, the trace switch, preview pages) are
 * answered the way the demo site answers them, with nothing behind them.
 */

import { Unsupported, type TransportDriver } from '../../infra/transport/driver';
import { noAnswer, type BackendCall, type Objection } from '../../domain/backendCalls';
import { EventHub } from '../../infra/eventHub';
import { TransportEvent } from '../../infra/transport/events';
import { decodeStateForListener } from '../../infra/transport/wireDecode';
import type { PaneId } from '../../domain/ids';
import type { CommandFailure, KeyBindings, ServerStateEncoded } from '../../domain/wire';
import type { Types } from 'effect';
import type { TraceSettings } from '../../domain/wireSettings';
import type { UiLayoutEdit } from '../../domain/ui/layout';
import { answerThemeCall, isThemeCall } from '../../infra/prefs';
import { TmuxOp, toTmuxCommand } from '../../domain/commands';

/**
 * The command the app sends on its own account when it connects, and again
 * when its cell changes: the cell size it announces (`AnnounceCellSize`). It
 * is no story's subject. A command waits for the answer to the one before
 * it, so a story that times a command's round trip would time this one too
 * if it took the artificial delay: it is answered at once.
 */
const CELL_SIZE_ANNOUNCE = toTmuxCommand(TmuxOp.AnnounceCellSize({ size: '' }));
const isAppsOwn = (command: string): boolean => command.startsWith(CELL_SIZE_ANNOUNCE);

/** A recording: the grid it was made at, the bindings in force, and a state per step. */
export interface Fixture {
  readonly cols: number;
  readonly rows: number;
  readonly keybindings: KeyBindings;
  readonly states: Readonly<Record<string, ServerStateEncoded>>;
  /** The preview document each preview pane read (`read_preview`), by pane id. */
  readonly previews?: Readonly<Record<string, unknown>>;
  /** What the server says its machine is called, for the status line. */
  readonly hostname?: string;
}

/** A story's hold on the adapter its harness made: `keep` is the `onAdapterReady`. */
export function adapterHolder(): {
  adapter: FixtureAdapter | null;
  keep: (a: FixtureAdapter) => void;
} {
  const holder = {
    adapter: null as FixtureAdapter | null,
    keep: (a: FixtureAdapter) => {
      holder.adapter = a;
    },
  };
  return holder;
}

/**
 * A recording as a story imports it (`import x from './fixtures/gen/x.json'`):
 * the JSON is the wire's own encoding, which the type cannot see through.
 */
export function asFixture(json: unknown): Fixture {
  return json as Fixture;
}

/**
 * When the app sends a command matching `match`, tmux's answer is the state
 * `to`. With `from`, only while the session is in that state: a toggle
 * (zoom, a swap) sends the same command both ways.
 */
export interface Transition {
  readonly match: RegExp;
  readonly from?: string;
  readonly to: string;
}

export interface FixtureAdapterOptions {
  fixture: Fixture;
  start: string;
  transitions?: ReadonlyArray<Transition>;
  /**
   * How long every command takes to answer, so a story can watch the app
   * between sending one and tmux answering it. The app's own cell-size
   * announce is the exception: it is answered at once.
   */
  commandDelayMs?: number;
  /**
   * Consulted before each command: a string makes tmux refuse it with that
   * message, as a real transport rejects one (`{ error, kind: 'tmux' }`).
   */
  failCommand?: (command: string) => string | false | null | undefined;
}

export class FixtureAdapter implements TransportDriver {
  readonly events = new EventHub<TransportEvent>();
  /** One recorded session; no tmux to read from. */
  readonly enumeratesSessions = false;
  readonly switchesServers = false;
  readonly answersQueries = false;
  /** Each command is answered at once, or after the delay, in turn. */
  readonly ordersSends = false;
  readonly takesSizeWhileConnecting = false;
  private readonly fixture: Fixture;
  private readonly transitions: ReadonlyArray<Transition>;
  private readonly commandDelayMs: number;
  private readonly failCommand: FixtureAdapterOptions['failCommand'];
  private current: string;
  /** Every command the app sent, in order. */
  readonly commands: string[] = [];
  /** Every change to the layout's state layer the app asked for (`edit_ui_layout`), in order. */
  readonly layoutEdits: UiLayoutEdit[] = [];
  /**
   * What the plugins' guards say to a close (`run_close_guards`), when a
   * story installs some; the answer waits for `gate`, so a story can show
   * the question while they are still being asked. None: not available.
   */
  closeGuards: { objections: Objection[]; gate: Promise<void> } | null = null;
  private traceSettings: Types.Mutable<TraceSettings> = {
    enabled: false,
    level: 'shape',
    path: '/home/demo/.local/state/tmuxy/trace.ndjson',
    locked: false,
  };
  /** The last client size answered, `colsxrows`. */
  private clientSize = '';
  /** Each pane's last staged page, revoked when the next replaces it. */
  private previewPages = new Map<string, string>();

  constructor(options: FixtureAdapterOptions) {
    this.fixture = options.fixture;
    this.transitions = options.transitions ?? [];
    this.commandDelayMs = options.commandDelayMs ?? 0;
    this.failCommand = options.failCommand;
    this.state(options.start);
    this.current = options.start;
  }

  /** Move to the recorded state `name` and tell the app, as tmux reporting a change would. */
  goTo(name: string): void {
    this.state(name);
    this.current = name;
    this.emitStateSnapshot();
  }

  /** Send the current state again, as an unsolicited update from the backend. */
  emitStateSnapshot(): void {
    const state = decodeStateForListener(this.state(this.current));
    if (state) this.events.emit(TransportEvent.State({ state, seq: null }));
  }

  /** An OSC 52 clipboard write from a pane, as the server forwards one. */
  emitClipboard(paneId: PaneId, text: string): void {
    this.events.emit(TransportEvent.Clipboard({ paneId, text }));
  }

  async connect(): Promise<void> {
    this.events.emit(
      TransportEvent.ConnectionInfo({
        defaultShell: 'bash',
        hostname: this.fixture.hostname ?? null,
      }),
    );
    this.events.emit(TransportEvent.KeyBindings({ keybindings: this.fixture.keybindings }));
  }

  disconnect(): void {}

  async switchSession(_sessionName: string): Promise<void> {
    this.events.emit(TransportEvent.Reconnection({ reconnecting: false }));
    this.emitStateSnapshot();
  }

  reconnectNow(): Unsupported {
    return new Unsupported('a recording has no link to retry');
  }

  shipTrace(): Unsupported {
    return new Unsupported('a recording keeps no trace');
  }

  /**
   * A blob, there being no server to serve the page under a policy header;
   * the frame's `sandbox` attribute still gives it an opaque origin.
   */
  async stagePreview(paneId: string, html: string): Promise<string> {
    const previous = this.previewPages.get(paneId);
    if (previous) URL.revokeObjectURL(previous);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    this.previewPages.set(paneId, url);
    return url;
  }

  async send(call: BackendCall): Promise<unknown> {
    if (isThemeCall(call)) return answerThemeCall(call);
    switch (call.cmd) {
      case 'get_initial_state':
        return this.state(this.current);
      case 'run_tmux_command':
        await this.runCommand(call.args.command);
        return null;
      case 'read_preview': {
        const document = this.fixture.previews?.[call.args.paneId];
        if (document === undefined || call.args.path != null) {
          throw { error: 'nothing recorded to read', kind: 'unavailable' } satisfies CommandFailure;
        }
        return document;
      }
      case 'get_scrollback_cells':
        return this.scrollback(call.args.paneId);
      // A recording cannot re-tile, so tmux's answer to a new size is the
      // screen it already drew. Once per size: the same size asked again (a
      // column narrows the client for good) changes nothing.
      case 'set_client_size': {
        const size = `${call.args.cols}x${call.args.rows}`;
        if (size !== this.clientSize) {
          this.clientSize = size;
          this.emitStateSnapshot();
        }
        return null;
      }
      // What the desktop host says for a detach it was asked for.
      case 'detach_client':
        this.events.emit(TransportEvent.Detached({ reason: 'detached' }));
        return null;
      case 'run_close_guards':
        if (!this.closeGuards) return noAnswer(call.cmd);
        await this.closeGuards.gate;
        return { objections: this.closeGuards.objections };
      // A recording has no layout to write: the edit is kept for the story.
      case 'edit_ui_layout':
        this.layoutEdits.push(call.args);
        return null;
      case 'get_trace_settings':
        return { ...this.traceSettings };
      case 'get_trace_share':
        return { text: '', lines: 0 };
      case 'set_trace_enabled':
        this.traceSettings.enabled = call.args.enabled;
        return this.traceSettings.enabled;
      case 'set_trace_level':
        this.traceSettings.level = call.args.level;
        return this.traceSettings.level;
      default:
        return noAnswer(call.cmd);
    }
  }

  private async runCommand(command: string): Promise<void> {
    if (!command) return;
    this.commands.push(command);
    const refusal = this.failCommand?.(command);
    if (this.commandDelayMs > 0 && !isAppsOwn(command)) {
      await new Promise((r) => setTimeout(r, this.commandDelayMs));
    }
    if (typeof refusal === 'string') {
      throw { error: refusal, kind: 'tmux' } satisfies CommandFailure;
    }
    const transition = this.transitions.find(
      (t) => (t.from === undefined || t.from === this.current) && t.match.test(command),
    );
    if (transition) this.goTo(transition.to);
  }

  /** A pane's rows as the recording has them: what is on its screen is all there is. */
  private scrollback(paneId: string) {
    const pane = this.state(this.current).panes.find((p) => p.tmux_id === paneId);
    const cells = pane?.content ?? [];
    return {
      cells,
      historySize: pane?.history_size ?? 0,
      start: 0,
      end: cells.length,
      width: pane?.width ?? this.fixture.cols,
    };
  }

  private state(name: string): ServerStateEncoded {
    const state = this.fixture.states[name];
    if (!state) {
      throw new Error(
        `no recorded state "${name}" (recorded: ${Object.keys(this.fixture.states).join(', ')})`,
      );
    }
    return state;
  }
}
