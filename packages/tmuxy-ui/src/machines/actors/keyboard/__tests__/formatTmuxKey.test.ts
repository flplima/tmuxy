/**
 * Every chord of a named key reaches tmux as keys `send-keys` can send. When
 * tmux cannot send a key to a program that asked for no extended keys,
 * `send-keys` types the name as text (`xC-BSpace` in the shell).
 *
 * The rule below is tmux's own: the key names of its `key-string.c`, and its
 * standard key mode (`input_key_vt10x` in `input-keys.c`), which drops Ctrl
 * from Tab and Enter, sends Ctrl+Space as NUL and has no byte for Ctrl with
 * Escape or with Backspace (the DEL its `backspace` option sends). A command
 * that sends such a key only to a pane in an extended key mode sends, in its
 * other branch, keys of the standard mode.
 */

import { describe, expect, it } from 'vitest';
import { formatTmuxKey, KEY_MAP } from '../keyFormatting';
import { TmuxOp, toTmuxCommand } from '../../../../domain/commands';
import { pid } from '../../../../test/wire';

/** The key names tmux's `key-string.c` knows, in the forms `KEY_MAP` uses. */
const TMUX_NAMES = new Set([
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  'IC',
  'DC',
  'Home',
  'End',
  'NPage',
  'PPage',
  'BTab',
  'Space',
  'BSpace',
  'Tab',
  'Enter',
  'Escape',
  'Up',
  'Down',
  'Left',
  'Right',
]);

/** `name` without its modifiers, and the modifiers. */
function parse(name: string): { base: string; modifiers: Set<string> } {
  let base = name;
  const modifiers = new Set<string>();
  while (/^[CMS]-./.test(base)) {
    modifiers.add(base[0]);
    base = base.slice(2);
  }
  return { base, modifiers };
}

const isName = (base: string) => TMUX_NAMES.has(base) || /^[\x20-\x7e]$/.test(base);

/** Whether `send-keys` sends `name` as a key to a program in tmux's standard key mode. */
function standardModeSends(name: string): boolean {
  const { base, modifiers } = parse(name);
  if (!isName(base)) return false;
  return !modifiers.has('C') || (base !== 'Escape' && base !== 'BSpace');
}

const BY_MODE =
  /^if-shell -F -t %3 '#\{m:Ext\*,#\{pane_key_mode\}\}' \{ send-keys -t %3 (\S+) \} \{ send-keys -t %3 (\S+) \}$/;

/** The key a pane in the standard key mode gets from `command`, and the one an extended mode gets. */
function keysOf(command: string): { standard: string; extended: string } {
  const byMode = BY_MODE.exec(command);
  if (byMode) return { extended: byMode[1], standard: byMode[2] };
  const plain = /^send-keys -t %3 (\S+)$/.exec(command);
  if (!plain) throw new Error(`not one key sent: ${command}`);
  return { extended: plain[1], standard: plain[1] };
}

const MODIFIERS = ['ctrlKey', 'altKey', 'shiftKey', 'metaKey'] as const;
const LABELS = { ctrlKey: 'Ctrl', altKey: 'Alt', shiftKey: 'Shift', metaKey: 'Meta' };

/** Every set of modifiers, none held included. */
const MODIFIER_SETS = Array.from({ length: 1 << MODIFIERS.length }, (_, bits) =>
  MODIFIERS.filter((_, i) => bits & (1 << i)),
);

describe('formatTmuxKey: a named key with modifiers', () => {
  const chords = Object.keys(KEY_MAP).flatMap((key) =>
    MODIFIER_SETS.map((held) => {
      const init: KeyboardEventInit = { key };
      for (const modifier of held) init[modifier] = true;
      return [[...held.map((m) => LABELS[m]), key].join('+'), init] as const;
    }),
  );

  it.each(chords)('%s reaches tmux as a key, never as text', (_name, init) => {
    const name = formatTmuxKey(new KeyboardEvent('keydown', init));
    const { standard, extended } = keysOf(
      toTmuxCommand(TmuxOp.SendKeys({ target: pid('%3'), keys: name })),
    );
    expect(standardModeSends(standard), standard).toBe(true);
    expect(isName(parse(extended).base), extended).toBe(true);
    expect(extended).toBe(name);
  });
});
