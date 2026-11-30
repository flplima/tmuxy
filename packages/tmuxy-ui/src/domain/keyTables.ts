/**
 * Key tables beyond prefix and root: the sticky modes a binding enters with
 * tmux's own `switch-client -T <table>` (PANE on `prefix p`, TAB on
 * `prefix t`).
 *
 * The client answers keys itself — it is the one holding the keyboard — so a
 * table switch never goes to tmux: it is read out of the binding and kept as
 * client state, and the rest of the binding is what gets sent. A table stays
 * active for as long as each key's binding enters it again, which is how tmux
 * itself makes a table sticky; a binding that names no table, `esc`, or a key
 * the table does not bind leaves it.
 */

import { list } from './commandHelpers';
import { commandListParts } from './store/parseCommand';
import type { CoreActionId } from './actions/registry';

const TABLE_SWITCH = /^(?:switch-client|switchc)\b.*\s-T\s+(\S+)/;

/**
 * A binding with its table switch taken out: `command` is what is left to
 * send (empty when the binding only switched), `table` the table it enters —
 * null for `root`, which is leaving every table — and undefined when it names
 * none.
 */
export function splitTableSwitch(command: string): {
  command: string;
  table: string | null | undefined;
} {
  let table: string | null | undefined;
  const rest: string[] = [];
  for (const part of commandListParts(command)) {
    const named = part.match(TABLE_SWITCH)?.[1];
    if (named === undefined) rest.push(part);
    else table = named === 'root' ? null : named;
  }
  return { command: list(rest), table };
}

/**
 * Keys the client answers itself, by table, each bound to the action it runs
 * (`actions/registry.ts`): what they open has no tmux window or pane behind
 * it (a sidebar's open/fixed state, the Tab Overview, the keys view), so
 * there is no binding for tmux to run. The keyboard actor runs the action;
 * the key labels name the key.
 */
export type ClientKeyAction = Extract<
  CoreActionId,
  | 'core.sidebar.left.toggle'
  | 'core.sidebar.right.toggle'
  | 'core.overview.toggle'
  | 'core.keys.toggle'
  | 'core.activity.toggle'
  | 'core.activity.most-urgent'
  | 'core.tab.move-left'
  | 'core.tab.move-right'
  | 'core.palette.open'
  | 'core.palette.go-to'
>;

export const CLIENT_KEYS: Record<string, Record<string, ClientKeyAction>> = {
  prefix: {
    s: 'core.sidebar.left.toggle',
    S: 'core.sidebar.right.toggle',
    w: 'core.overview.toggle',
    '?': 'core.keys.toggle',
    A: 'core.activity.toggle',
    U: 'core.activity.most-urgent',
    P: 'core.palette.open',
    g: 'core.palette.go-to',
  },
  tab: { o: 'core.overview.toggle', '<': 'core.tab.move-left', '>': 'core.tab.move-right' },
};

/**
 * Client keys on keys tmux binds nothing to by default. A binding found on
 * one is the user's own or a plugin's, and it wins: the client answers the
 * key only while the table has none.
 */
const YIELDING_CLIENT_KEYS: ReadonlySet<CoreActionId> = new Set([
  'core.activity.toggle',
  'core.activity.most-urgent',
  'core.palette.open',
  'core.palette.go-to',
]);

/** The action key `key` of `table` runs; `bound` says the table has a binding on it. */
export function clientKeyFor(
  table: string,
  key: string,
  bound: boolean,
): ClientKeyAction | undefined {
  const action = CLIENT_KEYS[table]?.[key];
  if (action && bound && YIELDING_CLIENT_KEYS.has(action)) return undefined;
  return action;
}

/**
 * The chords the keyboard actor answers before any table: ctrl+0 opens the
 * Tab Overview, ctrl+1-9 picks a tab by its position in the strip
 * (`TAB_POSITION_CHORDS`), and ctrl+shift+k (cmd+k on a Mac, `PALETTE_CHORD_MAC`)
 * opens the command palette.
 */
export const CLIENT_CHORDS: Partial<Record<CoreActionId, string>> = {
  'core.overview.toggle': 'ctrl+0',
  'core.palette.open': 'ctrl+shift+k',
};
export const PALETTE_CHORD_MAC = 'cmd+k';
export const TAB_POSITION_CHORDS = 'ctrl+1-9';
