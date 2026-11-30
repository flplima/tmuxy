/**
 * The tmux actor's plugin events: a click on a link a plugin may handle, a
 * plugin's action run with the selection behind a token, and the plugins'
 * guards asked before a close. Kept apart from `tmuxActor.ts`, which hands
 * in its own runners.
 */

import type { AnyActorRef } from 'xstate';
import { Effect } from 'effect';
import type { PaneId } from '../../domain/ids';
import { couldNotCheck, type GuardCall } from '../../domain/closeGuard';
import { TmuxOp } from '../../domain/commands';
import type { Objection, PlainCall } from '../../domain/backendCalls';
import type { AppRuntime } from '../../infra/runtime';
import { openExternalUrl } from '../../infra/openUrl';
import { formatAdapterError, type AdapterError } from '../../infra/transport/AdapterError';
import type { TmuxTransport } from '../../infra/transport/TmuxTransport';
import { withTransport } from './withTransport';

export type PluginEvent =
  /**
   * Ask the server whether a plugin's link handler takes a click; launch its
   * action, else open `fallbackUrl` (if any) in the browser.
   */
  | ({
      type: 'OPEN_PLUGIN_LINK';
      paneId: PaneId;
      fallbackUrl: string | null;
    } & Extract<PlainCall, { readonly cmd: 'open_link' | 'open_text' }>)
  /** Run a plugin's action, preparing a token for the selection first. */
  | {
      type: 'RUN_PLUGIN_ACTION';
      plugin: string;
      action: string;
      paneId: PaneId;
      selection: string | null;
    }
  /** Ask the plugins' guards about a close; answers CLOSE_GUARDS_ANSWERED with `ticket`. */
  | ({ type: 'RUN_CLOSE_GUARDS'; ticket: number } & GuardCall);

const PLUGIN_EVENTS: ReadonlySet<string> = new Set<PluginEvent['type']>([
  'OPEN_PLUGIN_LINK',
  'RUN_PLUGIN_ACTION',
  'RUN_CLOSE_GUARDS',
]);

export function isPluginEvent(event: { type: string }): event is PluginEvent {
  return PLUGIN_EVENTS.has(event.type);
}

/**
 * How long a close waits for its guards' answer before counting it as "could
 * not check": past the server's own 3 s guard timeout (`GUARD_TIMEOUT`), so
 * only a call that is lost on the way runs into it.
 */
const GUARDS_ANSWER_WAIT = '10 seconds';

/** What the handlers need of the tmux actor. */
export interface PluginRunners {
  runtime: AppRuntime;
  run: <T>(
    effect: Effect.Effect<T, AdapterError, TmuxTransport>,
    opts: { onSuccess?: (value: T) => void; logPrefix?: string },
  ) => void;
  runOp: (op: TmuxOp) => void;
  logError: (message: string) => void;
  parent: AnyActorRef;
}

export function runPluginEvent(event: PluginEvent, r: PluginRunners): void {
  if (event.type === 'OPEN_PLUGIN_LINK') openPluginLink(event, r);
  else if (event.type === 'RUN_PLUGIN_ACTION') runPluginAction(event, r);
  else runCloseGuards(event, r);
}

/**
 * Ask the server's plugin guards about a close. A call that fails or never
 * answers is one objection, as the CLI counts it: the safe side.
 */
function runCloseGuards(
  event: Extract<PluginEvent, { type: 'RUN_CLOSE_GUARDS' }>,
  r: PluginRunners,
): void {
  const answer = (objections: readonly Objection[]) =>
    r.parent.send({ type: 'CLOSE_GUARDS_ANSWERED', ticket: event.ticket, objections });
  r.runtime.runFork(
    Effect.match(
      withTransport((t) =>
        t.call('run_close_guards', { event: event.event, target: event.target }),
      ).pipe(Effect.timeout(GUARDS_ANSWER_WAIT)),
      {
        onFailure: (e) => {
          const reason =
            e._tag === 'TimeoutException'
              ? `no answer in ${GUARDS_ANSWER_WAIT}`
              : formatAdapterError(e);
          r.logError(`run_close_guards -> ${reason}`);
          answer([couldNotCheck(reason)]);
        },
        onSuccess: (guards) => answer(guards.objections),
      },
    ),
  );
}

/**
 * Ask the server whether a plugin's link handler takes the click; launch its
 * action, else open the fallback URL (if any) in the browser.
 */
function openPluginLink(
  event: Extract<PluginEvent, { type: 'OPEN_PLUGIN_LINK' }>,
  r: PluginRunners,
): void {
  const fallback = () => {
    if (event.fallbackUrl) openExternalUrl(event.fallbackUrl);
  };
  r.runtime.runFork(
    Effect.match(
      withTransport((t) =>
        event.cmd === 'open_link'
          ? t.call('open_link', event.args)
          : t.call('open_text', event.args),
      ),
      {
        // The link still opens, as the fallback; the log says why it was one.
        onFailure: (e) => {
          r.logError(`${event.cmd} -> ${formatAdapterError(e)}`);
          fallback();
        },
        onSuccess: (prepared) => {
          if (!prepared) return fallback();
          r.runOp(
            TmuxOp.PluginAction({
              plugin: prepared.plugin,
              action: prepared.action,
              paneId: event.paneId,
              token: prepared.token,
            }),
          );
        },
      },
    ),
  );
}

/** Run a plugin's action, preparing a token for the selection first. */
function runPluginAction(
  event: Extract<PluginEvent, { type: 'RUN_PLUGIN_ACTION' }>,
  r: PluginRunners,
): void {
  const launch = (token: string | null) =>
    r.runOp(
      TmuxOp.PluginAction({
        plugin: event.plugin,
        action: event.action,
        paneId: event.paneId,
        token,
      }),
    );
  if (event.selection === null) {
    launch(null);
  } else {
    // The selected text goes to the server, which writes it into the
    // invocation token; only the token's id rides the command.
    r.run(
      withTransport((t) =>
        t.call('prepare_plugin_action', {
          plugin: event.plugin,
          action: event.action,
          paneId: event.paneId,
          selection: event.selection,
        }),
      ),
      {
        onSuccess: (prepared) => launch(prepared.token),
        logPrefix: 'prepare_plugin_action',
      },
    );
  }
}
