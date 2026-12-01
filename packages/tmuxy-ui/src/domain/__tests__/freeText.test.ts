/**
 * Free text where a tmux command takes an operand is read as flags when it
 * starts with a dash and no `--` comes before it: tmux refuses the command
 * ("unknown flag -1") and the paste, the typed text or the new name is lost.
 *
 * Every op goes through a model of tmux's parser (`test/tmuxArgs.ts`) with
 * dash-led text in each field that holds free text, and the text must come
 * back, byte for byte, from where tmux finds it (the rows: `test/opRows.ts`).
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { renameSessionPrompt, renameWindowPrompt, toTmuxCommand } from '../commands';
import { flagOf, formatExpanded, promptFilled, tmuxCommands } from '../../test/tmuxArgs';
import { check, operand, ROWS, TAGS } from '../../test/opRows';

/** Text that starts with a dash: alone, as a flag tmux knows, past one chunk (500 characters). */
const DASHED = [
  '-1',
  '-',
  '--',
  '-a -b x',
  '--help',
  '-t %1',
  "-it's",
  '-1\n-2',
  '-"q" $x #{y} ; a\\;b ~',
  `-${'x'.repeat(499)}-a -b`,
];

describe('free text that starts with a dash', () => {
  it.each(TAGS)('%s: tmux reads every command it sends, and its text comes back', (tag) => {
    for (const text of DASHED) check(ROWS[tag], text);
  });

  it('holds for any text that starts with a dash, any length', () => {
    const alphabet = fc.constantFrom(
      '-',
      '-',
      '-',
      'a',
      '1',
      ' ',
      '\n',
      "'",
      '"',
      '\\',
      '$',
      ';',
      '#',
      '%',
      'é',
    );
    const text = fc.array(alphabet, { maxLength: 1100 }).map((chars) => `-${chars.join('')}`);
    fc.assert(
      fc.property(fc.constantFrom(...TAGS), text, (tag, t) => check(ROWS[tag], t)),
      { numRuns: 300 },
    );
  });

  it('a name typed at a rename prompt that starts with a dash is the new name', () => {
    for (const [prompt, verb] of [
      [renameWindowPrompt(), 'rename-window'],
      [renameSessionPrompt(), 'rename-session'],
    ] as const) {
      const [cmd] = tmuxCommands(toTmuxCommand(prompt));
      for (const name of DASHED.filter((t) => !t.includes('\n'))) {
        const [renamed] = tmuxCommands(promptFilled(operand(cmd), name));
        expect(renamed.verb).toBe(verb);
        // What was typed is format-expanded, as at tmux's own `prefix ,`.
        expect(operand(renamed)).toBe(formatExpanded(name));
      }
    }
  });

  it('is what the model reads as tmux does: a dash-led operand with no `--` is refused', () => {
    expect(() => tmuxCommands('set-buffer -b tmuxy-paste "-1"')).toThrow('unknown flag -1');
    expect(() => tmuxCommands("rename-window -t @1 '-t'")).toThrow('-t expects an argument');
    expect(tmuxCommands("set-buffer -a -b tmuxy-paste -- '-a'")[0].operands).toEqual(['-a']);
    expect(tmuxCommands('send-keys -t %1 -')[0].operands).toEqual(['-']);
    expect(flagOf(tmuxCommands("select-pane -t %1 -T '-1'")[0], 'T')).toBe('-1');
  });
});
