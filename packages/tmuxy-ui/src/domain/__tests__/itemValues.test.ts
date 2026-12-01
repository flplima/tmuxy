import { describe, expect, it } from 'vitest';
import { pid } from '../../test/wire';
import {
  parseTextItems,
  safeClass,
  safePercentage,
  textFormats,
  textItemsQuery,
} from '../ui/itemValues';
import type { UiAreaEntry } from '../ui/layout';

const entry = (id: string, text?: string, kind: 'text' | 'exec' = 'text'): UiAreaEntry => ({
  id,
  item: { kind, ...(text === undefined ? {} : { text }) },
});

describe('text items', () => {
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
    const query = textItemsQuery(pid('%3'), formats);
    expect(query).toBe(
      "display-message -p -t %3 '#{pane_current_command}␞#{pane_current_path} it'\\''s'",
    );
    const values = parseTextItems(['user.cmd', 'user.path'], 'vim␞#[fg=red]/home/me#[default] x\n');
    expect(values).toEqual({ 'user.cmd': 'vim', 'user.path': '/home/me x' });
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
