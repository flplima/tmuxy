/**
 * Every `TmuxOp`, as tmux reads what it sends (`test/tmuxArgs.ts`):
 *
 * - any text in a free-text field, whatever it holds (a quote, `;`, `\;`,
 *   `{`, a newline, ESC, `#(…)` or `#{…}` that tmux would run or replace,
 *   any script), comes back as itself from where tmux uses it, and adds no
 *   command of its own;
 * - every `-t` and `-s` names its object by id (`%N`, `@N`, `$N`) or a
 *   session by its whole name (`=name`): a bare name is matched as a prefix
 *   or as a window of the current session, an index shifts under the client;
 * - an op given a predicted pane or window (a placeholder id tmux never
 *   heard of) sends nothing that names it.
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { TmuxOp, toTmuxCommand } from '../commands';
import { placeholderPaneId, placeholderWindowId } from '../ids';
import { tmuxCommands, type TmuxCommand } from '../../test/tmuxArgs';
import { check, ROWS, TAGS, type AnyRow, type Tag } from '../../test/opRows';

const opOf = (row: AnyRow, text: string): TmuxOp =>
  typeof row.op === 'function' ? row.op(text) : row.op;

/** Every command sent, those inside `{ … }` blocks too. */
const everyCommand = (sent: ReadonlyArray<TmuxCommand>): TmuxCommand[] =>
  sent.flatMap((c) => [
    c,
    ...c.operands.flatMap((o) => (typeof o === 'string' ? [] : everyCommand(o))),
  ]);

const verbsOf = (tag: Tag, text: string): Set<string> =>
  new Set(everyCommand(tmuxCommands(toTmuxCommand(opOf(ROWS[tag], text)))).map((c) => c.verb));

/** Pieces that mean something to tmux's parser, its format expansion, a shell or a terminal. */
const HOSTILE = [
  'a',
  ' ',
  '-',
  ';',
  '\\;',
  '\\',
  '{',
  '}',
  "'",
  '"',
  '#(id)',
  '#{pane_id}',
  '#[fg=red]',
  '##',
  '#S',
  '#,',
  '#',
  '$HOME',
  '~',
  '%1',
  ':',
  '\n',
  '\t',
  '\x1b',
  '\x9b',
  'é',
  '日本',
  '🙂',
];

/**
 * The verbs an op sends for plain text, and for a pane id where a target may
 * go (a paste to a pane checks whether its window is synchronized).
 */
const PLAIN_VERBS = new Map(
  TAGS.map((tag) => [
    tag,
    new Set(['x\ny', 'x'.repeat(1100), '%1'].flatMap((p) => [...verbsOf(tag, p)])),
  ]),
);

describe('every op, any text', () => {
  it('comes back as itself from where tmux uses it, and sends no command of its own', () => {
    const text = fc
      .array(fc.constantFrom(...HOSTILE), { maxLength: 400 })
      .map((pieces) => pieces.join(''));
    fc.assert(
      fc.property(fc.constantFrom(...TAGS), text, (tag, t) => {
        check(ROWS[tag], t);
        for (const verb of verbsOf(tag, t))
          expect(PLAIN_VERBS.get(tag), `${tag}: ${verb}`).toContain(verb);
      }),
      { numRuns: 1000 },
    );
  });

  it.each([
    ['a format tmux would run', '#(touch /tmp/x)'],
    ['a format tmux would replace', '#{session_name} #S'],
    ['a style, kept as it is', '#[fg=red]x ##[y'],
    ['a command after a separator', "x' ; kill-server ; '"],
    ['a character split across chunks', `${'x'.repeat(499)}🙂`],
  ])('%s', (_, text) => {
    for (const tag of TAGS) check(ROWS[tag], text);
  });
});

const ID_FORM = /^(%\d+|@\d+|\$\d+|=[^:]+:?)$/;

/**
 * The verbs whose -t is a target-session. Anywhere else (`set-option`,
 * `send-keys`, …) a session goes as `=name:`: there tmux reads a bare
 * `=name` as a pane, then as a session literally named `=name`.
 */
const TARGET_SESSION_VERBS = ['kill-session', 'switch-client', 'rename-session'];

/**
 * A target the client spells another way, and why it is exact. Only ever
 * shrinks: a new entry needs a reason tmux resolves it to one object.
 */
const OTHER_TARGETS: Readonly<Record<string, string>> = {
  // `select-pane -t @N.+`: the next pane of a window named by its id.
  '@1.+': 'a pane relative to a window id',
  // `set-option -w -t :<name>` right after the `break-pane -n <name>` that
  // made the window: the sidebar's own fixed name, unique in the session.
  ':__sidebar-left': "the sidebar window's unique name, in the same list that named it",
};

describe('targets', () => {
  it('every -t and -s names its object by id, or a session by its whole name', () => {
    const seen = new Set<string>();
    for (const tag of TAGS) {
      for (const cmd of everyCommand(tmuxCommands(toTmuxCommand(opOf(ROWS[tag], 'name'))))) {
        for (const [letter, value] of cmd.flags) {
          if ((letter !== 't' && letter !== 's') || value === null) continue;
          if (cmd.verb === 'new-session' && letter === 's') continue; // the name it creates
          if (/^=[^:]+$/.test(value)) {
            // tmux strips the `=` of a bare `=name` only where -t is a target-session.
            expect(TARGET_SESSION_VERBS, `${tag}: ${cmd.verb} -t ${value}`).toContain(cmd.verb);
          }
          if (ID_FORM.test(value)) continue;
          expect(OTHER_TARGETS, `${tag}: ${cmd.verb} -${letter} ${value}`).toHaveProperty([value]);
          seen.add(value);
        }
      }
    }
    // An entry nothing sends any more goes.
    expect([...seen].sort()).toEqual(Object.keys(OTHER_TARGETS).sort());
  });

  it('a session name that is a prefix of another, or a number, is still that session', () => {
    for (const name of ['main', '1', 'work:1', '%1', '@1']) {
      const [cmd] = tmuxCommands(toTmuxCommand(TmuxOp.KillSession({ name })));
      expect(cmd.flags).toContainEqual(['t', `=${name}`]);
    }
  });
});

/** `value` with every pane or window id in it a placeholder. */
function predicted(value: unknown): unknown {
  if (typeof value === 'string') {
    if (/^%\d+$/.test(value)) return placeholderPaneId(value);
    if (/^@\d+$/.test(value)) return placeholderWindowId(value);
    return value;
  }
  if (Array.isArray(value)) return value.map(predicted);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, predicted(v)]));
  }
  return value;
}

describe('predicted panes and windows', () => {
  it.each(TAGS)('%s never names a placeholder to tmux', (tag) => {
    const { _tag, ...fields } = opOf(ROWS[tag], 'name');
    const op = { _tag, ...(predicted(fields) as object) } as TmuxOp;
    expect(toTmuxCommand(op)).not.toContain('__placeholder_');
  });
});
