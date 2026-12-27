import { describe, expect, it } from 'vitest';
import type { ClientState } from '../../../domain/client';
import type { CellLine } from '../../../domain/wireCells';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { watchView } from '../view';

const line = (text: string): CellLine => Array.from(text, (c) => ({ c }));

const session: ClientState = {
  sessionName: 's',
  activeWindowId: wid('@1'),
  activePaneId: pid('%1'),
  totalWidth: 80,
  totalHeight: 24,
  focusRequest: '',
  pluginsRev: '',
  themeRev: '',
  cellPx: '',
  windows: [
    modelWindow(wid('@1'), 1, { name: 'code' }),
    modelWindow(wid('@2'), 2, { name: 'logs' }),
    modelWindow(wid('@3'), 3, { windowType: 'float' }),
  ],
  panes: [
    modelPane(pid('%2'), wid('@1'), { command: 'npm', x: 61, y: 1, width: 39, height: 20 }),
    modelPane(pid('%1'), wid('@1'), {
      command: 'claude',
      paneState: 'needs-input',
      active: true,
      y: 1,
      width: 60,
      height: 20,
      content: [line('漢 ok  '), line('─'.repeat(60)), line('    '), line('')],
    }),
    modelPane(pid('%3'), wid('@2'), { command: 'tail', width: 100, height: 20 }),
  ],
};

describe('watchView', () => {
  it('maps the active tab’s panes in reading order and in percent, with each pane’s state and the most urgent on its tab', () => {
    const view = watchView(session, null);
    expect(view.tabs.map((t) => [t.label, t.shown, t.state])).toEqual([
      ['1:code', true, 'needs-input'],
      ['2:logs', false, 'idle'],
    ]);
    expect(view.panes.map((p) => [p.command, p.state, p.box])).toEqual([
      ['claude', 'needs-input', { left: 0, top: 0, width: 60, height: 100 }],
      ['npm', 'idle', { left: 61, top: 0, width: 39, height: 100 }],
    ]);
  });

  it('shows the tab picked on the watch, and the active one again when that tab closes', () => {
    expect(watchView(session, wid('@2')).panes.map((p) => p.command)).toEqual(['tail']);
    expect(watchView(session, wid('@9')).panes.map((p) => p.command)).toEqual(['claude', 'npm']);
  });

  it('gives a pane’s text without trailing blanks, the cell after a wide character or a rule that would wrap', () => {
    expect(watchView(session, null).panes[0].lines).toEqual(['漢ok', '─'.repeat(20)]);
  });
});
