/**
 * Ctrl+Backspace and Ctrl+Escape reach a pane by its key mode: the key itself
 * for a program that asked for extended keys, what xterm sends for it to any
 * other, and never the key's name typed as text.
 */

import { describe, expect, it } from 'vitest';
import { TmuxOp, toTmuxCommand } from '../commands';
import { pid } from '../../test/wire';

const EXT = "'#{m:Ext*,#{pane_key_mode}}'";
const byMode = (to: string, extended: string, classic: string) =>
  `if-shell -F -t ${to} ${EXT} { send-keys -t ${to} ${extended} } { send-keys -t ${to} ${classic} }`;
const sent = (keys: string, target: string = pid('%3')) =>
  toTmuxCommand(TmuxOp.SendKeys({ target, keys }));

describe('toTmuxCommand: a key tmux can only send in an extended key mode', () => {
  it.each([
    ['C-BSpace', 'C-h'],
    ['C-S-BSpace', 'C-h'],
    ['C-M-BSpace', 'C-M-h'],
    ['C-Escape', 'Escape'],
    ['C-M-Escape', 'M-Escape'],
    ['C-S-Escape', 'S-Escape'],
  ])('%s goes by the pane key mode, else as %s', (keys, classic) => {
    expect(sent(keys)).toBe(byMode('%3', keys, classic));
  });

  it('reads the key mode of the pane it types into, a session target too', () => {
    expect(sent('C-BSpace', 'work')).toBe(byMode("'=work:'", 'C-BSpace', 'C-h'));
  });

  it('keeps the keys around it, in order', () => {
    expect(sent('a C-BSpace C-BSpace Enter')).toBe(
      [
        'send-keys -t %3 a',
        byMode('%3', 'C-BSpace', 'C-h'),
        byMode('%3', 'C-BSpace', 'C-h'),
        'send-keys -t %3 Enter',
      ].join(' \\; '),
    );
  });

  it.each(['BSpace', 'M-BSpace', 'Escape', 'M-Escape', 'C-h', 'C-Up', 'C-c', '-X cancel'])(
    '%s is sent as it is',
    (keys) => {
      expect(sent(keys)).toBe(`send-keys -t %3 ${keys}`);
    },
  );
});
