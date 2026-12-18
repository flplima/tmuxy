/**
 * Keys tmux sends only to a program that asked for extended keys. tmux names
 * Ctrl+Backspace and Ctrl+Escape (`C-BSpace`, `C-Escape`), but its standard
 * key mode has no byte for them: to a program that asked for no extended
 * keys, `send-keys` would type the name as text. So each goes by the pane's
 * key mode (`#{pane_key_mode}`: `Ext 1`, `Ext 2` or `VT10x`, tmux 3.5 and
 * later): the key itself where the program asked, else what xterm sends for
 * it, Ctrl+H for Ctrl+Backspace and Escape for Ctrl+Escape. An older tmux
 * expands the format to nothing, and the second goes. `typedKeys`
 * (`commandHelpers.ts`) spells the command.
 */

/** A format true for a pane whose program asked for extended keys. */
export const EXTENDED_KEY_MODE = '#{m:Ext*,#{pane_key_mode}}';

/** Keys sent as they are (`standard` null), or one key and what goes in its place in the standard key mode. */
export interface KeyRun {
  readonly keys: string;
  readonly standard: string | null;
}

/** What a terminal in the standard key mode sends for `key`, where tmux cannot send `key` there; null for any other key. */
function standardModeKey(key: string): string | null {
  const chord = /^((?:[CMS]-)*)(BSpace|Escape)$/.exec(key);
  const modifiers = chord?.[1].split('-').filter(Boolean) ?? [];
  if (!chord || !modifiers.includes('C')) return null;
  if (chord[2] === 'Escape') return [...modifiers.filter((m) => m !== 'C'), 'Escape'].join('-');
  return [...modifiers.filter((m) => m !== 'S'), 'h'].join('-');
}

/** `keys`, space-separated key names or flags first, cut where a key goes by the key mode, in order. */
export function keyRuns(keys: string): KeyRun[] {
  if (keys.startsWith('-')) return [{ keys, standard: null }];
  const runs: KeyRun[] = [];
  let plain: string[] = [];
  const endPlain = () => {
    if (plain.length > 0) runs.push({ keys: plain.join(' '), standard: null });
    plain = [];
  };
  for (const key of keys.split(' ')) {
    const standard = standardModeKey(key);
    if (standard === null) {
      plain.push(key);
    } else {
      endPlain();
      runs.push({ keys: key, standard });
    }
  }
  endPlain();
  return runs;
}
