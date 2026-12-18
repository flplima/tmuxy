import { describe, expect, it } from 'vitest';
import { pid } from '../../test/wire';
import { formatExpanded, tmuxCommands } from '../../test/tmuxArgs';
import {
  parseTextItems,
  safeClass,
  safePercentage,
  textFormats,
  textItemsQuery,
  textValueKey,
} from '../ui/itemValues';
import type { UiAreaEntry } from '../ui/layout';

const entry = (id: string, text?: string, kind: 'text' | 'exec' = 'text'): UiAreaEntry => ({
  id,
  item: { kind, ...(text === undefined ? {} : { text }) },
});

describe('text items', () => {
  it('a text that starts with a dash is asked for as text, not read by tmux as flags', () => {
    for (const text of ['-QA #{pane_current_command}', '- sep', '--help', '-t %1']) {
      const formats = textFormats([entry('user.where', text)]);
      const query = textItemsQuery(pid('%3'), { active: formats, tab: [], pane: [] });
      const [asked] = tmuxCommands(query);
      expect(asked.verb).toBe('display-message');
      expect(asked.operands).toEqual([formatExpanded(`${text}␝␝`)]);
    }
  });

  it('ask tmux for every format at once, for the active pane, and read each answer back', () => {
    const formats = textFormats([
      entry('user.cmd', '#{pane_current_command}'),
      entry('user.path', "#{pane_current_path} it's"),
      entry('user.cmd', '#{pane_current_command}'),
      entry('user.run', undefined, 'exec'),
      entry('user.pushed'),
      entry('user.job', '#(date)'),
    ]);
    expect(formats.map(([id]) => id)).toEqual(['user.cmd', 'user.path']);
    const query = textItemsQuery(pid('%3'), { active: formats, tab: [], pane: [] });
    expect(query).toBe(
      "display-message -p -t %3 -- '#{pane_current_command}␞#{pane_current_path} it'\\''s␝␝'",
    );
    const ids = { active: ['user.cmd', 'user.path'], tab: [], pane: [] };
    const values = parseTextItems(ids, 'vim␞#[fg=red]/home/me#[default] x␝␝\n');
    expect(values).toEqual({ 'user.cmd': 'vim', 'user.path': '/home/me x' });
  });

  it('never sends a text that could run a command once tmux expands it', () => {
    const refused = [
      '#(date)',
      '#␞(date)',
      '#␟(date)',
      '#␜(date)',
      '#␝(date)',
      '#{E:pane_title}',
      '#{T:pane_current_path}',
      '#{T;=10:pane_current_path}',
    ];
    const formats = textFormats([
      ...refused.map((text, i) => entry(`user.bad${i}`, text)),
      entry('user.ok', '#{?window_zoomed_flag,Z,} E: T:'),
    ]);
    expect(formats.map(([id]) => id)).toEqual(['user.ok']);
  });

  it('expand a tab item for every tab and a pane item for every pane, in the same query', () => {
    const query = textItemsQuery(pid('%3'), {
      active: [],
      tab: [['user.zoom', '#{?window_zoomed_flag,Z,}']],
      pane: [['user.where', 'in #{pane_current_path}, ok}']],
    });
    // A loop's argument ends at a bare comma or brace: the user's are escaped,
    // the ones inside their own #{...} are not.
    expect(query).toBe(
      "display-message -p -t %3 -- '␝#{W:#{window_id}␟#{?window_zoomed_flag,Z,}␜}" +
        "␝#{W:#{P:#{pane_id}␟in #{pane_current_path}#, ok#}␜}}'",
    );
    const output = '␝@1␟Z␜@2␟␜␝%1␟in /a, ok}␜%4␟in /b, ok}␜\n';
    const values = parseTextItems({ active: [], tab: ['user.zoom'], pane: ['user.where'] }, output);
    expect(values).toEqual({
      [textValueKey('user.zoom', '@1')]: 'Z',
      [textValueKey('user.zoom', '@2')]: '',
      [textValueKey('user.where', '%1')]: 'in /a, ok}',
      [textValueKey('user.where', '%4')]: 'in /b, ok}',
    });
  });
});

describe('a pushed or run value', () => {
  it('keeps a class only when it is one plain word, and a percentage only in range', () => {
    expect(safeClass({ text: '', class: 'warn' })).toBe('warn');
    expect(safeClass({ text: '', class: 'x" onclick="y' })).toBeUndefined();
    expect(safeClass({ text: '', class: 'Upper' })).toBeUndefined();
    expect(safePercentage({ text: '', percentage: 42.4 })).toBe(42);
    expect(safePercentage({ text: '', percentage: 140 })).toBeUndefined();
  });
});
