/**
 * The key row's keys (`phone.keys`, `domain/ui/phoneAreas.ts`) as KeyRow
 * presses them: tmuxy's own key actions (`core.keys.*`) press through the
 * keyboard path, and any other action runs as a bar's button does.
 */

import { isCoreActionId, type PhoneKeyPress } from '../../domain/actions/registry';
import type { PhoneKey } from '../../domain/ui/phoneAreas';
import { actionRun } from '../../machines/actionRuns';

/** A key and what it presses. */
export interface RowKey extends PhoneKey {
  /** What the key presses itself; null for an action it runs. */
  readonly press: PhoneKeyPress | null;
  /** An arrow: it repeats while held and hands over to the arrow a finger slides onto. */
  readonly arrow: boolean;
}

/** What `key` presses, when its action is one of the key row's own. */
function pressOf(key: PhoneKey): PhoneKeyPress | null {
  if (!isCoreActionId(key.action)) return null;
  const run = actionRun(key.action, {}, key.args);
  return run.kind === 'local' && run.local.verb === 'phone-key' ? run.local.press : null;
}

export function rowKeys(keys: readonly PhoneKey[]): RowKey[] {
  return keys.map((key) => {
    const press = pressOf(key);
    return { ...key, press, arrow: press?.kind === 'key' && press.key.startsWith('Arrow') };
  });
}

/** How a key pressing `key` is named to a screen reader. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  ArrowLeft: 'Left',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowRight: 'Right',
};

/** A key's accessible name; the prefix's carries the bindings' prefix key. */
export function rowKeyName(key: RowKey, prefixKey: string): string {
  switch (key.press?.kind) {
    case 'key':
      return KEY_NAMES[key.press.key] ?? key.press.key;
    case 'modifier':
      return key.press.modifier === 'ctrl' ? 'Control' : 'Alt';
    case 'prefix':
      return `Prefix (${prefixKey})`;
    case 'keyboard':
      return 'Toggle keyboard (hold to write and send)';
    case 'mic':
      return 'Dictate';
    default:
      return key.label;
  }
}
