/**
 * An action's key: the hint a menu item, tooltip or palette row shows, read
 * from the live bindings so it names what the config binds, and the key it
 * has out of the box, for the manifest.
 */

import type { KeyBindings } from '../wire';
import type { TmuxOp } from '../commands';
import { clientKeyHint, keyHint, tableKeysFor } from '../keyLabels';
import { CLIENT_CHORDS, CLIENT_KEYS } from '../keyTables';
import { actionDef, type ActionArgs, type CoreActionId } from './registry';

const NO_ARGS: ActionArgs = {};

/** The op an action's binding runs, when tmux binds it. */
export function actionKeyOp(id: CoreActionId, args: ActionArgs = NO_ARGS): TmuxOp | undefined {
  const def = actionDef(id);
  if (def.keyOp === 'op') return def.op?.({}, args);
  return def.keyOp;
}

/**
 * The key hint for an action: its fixed chord, the binding of the op its
 * key runs, or the key the client answers itself. Undefined when nothing
 * reaches it from the keyboard.
 */
export function actionKeyHint(
  keybindings: KeyBindings | null,
  id: CoreActionId,
  args: ActionArgs = NO_ARGS,
  isMac = false,
): string | undefined {
  const def = actionDef(id);
  if (def.chord) return def.chord;
  const op = actionKeyOp(id, args);
  if (op) return keyHint(keybindings, op);
  return clientKeyHint(keybindings, id, isMac);
}

/**
 * The key an action has under `defaults` (the bindings tmuxy ships), as the
 * catalog writes it: `<table> <key>` for one tmux runs, `app <keys>` for one
 * the client answers. Undefined for an action with none.
 */
export function defaultActionKey(defaults: KeyBindings, id: CoreActionId): string | undefined {
  const def = actionDef(id);
  if (def.chord) return `app ${def.chord}`;
  const op = actionKeyOp(id);
  if (op) {
    for (const table of ['prefix', 'root', ...Object.keys(defaults.tables)]) {
      const key = tableKeysFor(defaults, table, op)[0];
      if (key) return `${table} ${key}`;
    }
    return undefined;
  }
  const chord = CLIENT_CHORDS[id];
  if (chord) return `app ${chord}`;
  for (const [table, keys] of Object.entries(CLIENT_KEYS)) {
    const key = Object.entries(keys).find(([, bound]) => bound === id)?.[0];
    if (key) return `app ${table} ${key}`;
  }
  return undefined;
}
