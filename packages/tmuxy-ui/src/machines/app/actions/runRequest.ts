/**
 * `tmuxy ui run <action>` (docs/CUSTOMIZATION.md, "Actions"): the CLI sets
 * the session's focus request to `run:` and the request as base64url JSON
 * (`ui_layout::run_request`), and every client of the session sees it. The
 * client runs it as the menu entry of that action would, and unsets it with
 * the other focus requests.
 */

import { Schema } from 'effect';
import type { AppMachineEvent } from '../../types/events';
import { PaneId } from '../../../domain/ids';
import { actionDef, isCoreActionId, type ActionArgs } from '../../../domain/actions/registry';
import { UI_RUN_REQUEST_PREFIX } from '../../../domain/tmuxyConstants.gen';
import { actionRun } from '../../actionRuns';

const RunRequest = Schema.Struct({
  action: Schema.String,
  paneId: Schema.NullOr(PaneId),
  args: Schema.Record({
    key: Schema.String,
    value: Schema.Union(Schema.String, Schema.Number, Schema.Boolean),
  }),
  stamp: Schema.String,
});
type RunRequest = Schema.Schema.Type<typeof RunRequest>;

const decode = Schema.decodeUnknownOption(Schema.parseJson(RunRequest));

export const isRunRequest = (value: string): boolean => value.startsWith(UI_RUN_REQUEST_PREFIX);

/** The request a focus request carries, or null when it is not one this client can read. */
export function parseRunRequest(value: string): RunRequest | null {
  if (!isRunRequest(value)) return null;
  const encoded = value.slice(UI_RUN_REQUEST_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
  try {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const parsed = decode(new TextDecoder().decode(bytes));
    return parsed._tag === 'Some' ? parsed.value : null;
  } catch {
    return null;
  }
}

/**
 * The events that run `request`, as its menu entry would: an op on the pane
 * it names (picked first, as a context menu does), an app event, or a plugin
 * action. An action only a menu surface can run (a dialog, a field, a native
 * call) is said, not run, and so is one that sends into a pane or changes
 * the send question (`input` in the registry): a program in a pane may
 * arrange and show things, never type where the user did not.
 */
export function runRequestEvents(request: {
  action: string;
  paneId: RunRequest['paneId'];
  args: ActionArgs;
}): AppMachineEvent[] {
  const { action, paneId, args } = request;
  if (!isCoreActionId(action)) {
    const dot = action.indexOf('.');
    if (dot <= 0) return [];
    return [
      {
        type: 'PLUGIN_ACTION',
        plugin: action.slice(0, dot),
        action: action.slice(dot + 1),
        paneId,
      },
    ];
  }
  if (actionDef(action).input) {
    return [{ type: 'NOTIFY', text: `${action} runs from the app only`, kind: 'error' }];
  }
  const run = actionRun(action, { paneId }, args);
  switch (run.kind) {
    case 'op':
      return [
        ...(paneId ? [{ type: 'SELECT_PANE' as const, paneId }] : []),
        {
          type: 'DISPATCH_OP',
          op: run.op,
        },
      ];
    case 'event':
      return [run.event];
    case 'local': {
      const where = run.local.verb === 'phone-key' ? "the phone's key row" : 'its menu';
      return [{ type: 'NOTIFY', text: `${action} runs from ${where} only`, kind: 'error' }];
    }
    default:
      return [{ type: 'NOTIFY', text: `${action} runs from its menu only`, kind: 'error' }];
  }
}

/** The last request run, so a model update that still carries it does not run it again. */
let lastRun = '';

/** What a focus request of `run:` asks, once per request, on a page someone is looking at. */
export function takeRunRequest(value: string): AppMachineEvent[] {
  if (value === lastRun) return [];
  lastRun = value;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return [];
  const request = parseRunRequest(value);
  return request ? runRequestEvents(request) : [];
}
