import { describe, expect, it } from 'vitest';
import type { ClientState } from '../../../domain/client';
import type { CellLine } from '../../../domain/wireCells';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { escapeHtml, ereaderView, runHtml, type EreaderView } from '../grid';

const line = (text: string): CellLine => Array.from(text, (c) => ({ c }));

const session = (overrides: Partial<ClientState>): ClientState => ({
  sessionName: 's',
  activeWindowId: null,
  activePaneId: null,
  totalWidth: 0,
  totalHeight: 0,
  focusRequest: '',
  pluginsRev: '',
  themeRev: '',
  focusRev: 0,
  cellPx: '',
  panes: [],
  windows: [],
  ...overrides,
});

const text = (view: EreaderView): string[] =>
  view.rows.map((row) => row.map((run) => run.text).join(''));

describe('ereaderView', () => {
  it('draws the active tab’s panes side by side, lists only tabs, and marks the keyboard pane’s cursor', () => {
    const view = ereaderView(
      session({
        activeWindowId: wid('@1'),
        windows: [
          modelWindow(wid('@1'), 1, { name: 'code' }),
          modelWindow(wid('@2'), 2, { name: 'logs' }),
          modelWindow(wid('@3'), 3, { windowType: 'float' }),
          modelWindow(wid('@4'), 4, { windowType: 'sidebar-left' }),
        ],
        panes: [
          modelPane(pid('%1'), wid('@1'), {
            width: 3,
            height: 2,
            content: [line('ab'), line('cd')],
          }),
          modelPane(pid('%2'), wid('@1'), {
            x: 4,
            width: 3,
            height: 2,
            active: true,
            cursorX: 1,
            cursorY: 0,
            content: [line('xyz'), line('uvw')],
          }),
          modelPane(pid('%3'), wid('@2'), { content: [line('elsewhere')] }),
        ],
      }),
    );

    expect(view.tabs.map((t) => [t.label, t.active])).toEqual([
      ['1:code', true],
      ['2:logs', false],
    ]);
    expect(view.target).toBe('%2');
    expect(text(view)).toEqual(['ab │xyz', 'cd │uvw']);
    // Exactly one inverted cell: the cursor, on `y` in the keyboard's pane.
    const inverted = view.rows.flatMap((row) => row.filter((run) => run.inverse));
    expect(inverted.map((run) => run.text)).toEqual(['y']);
  });

  it('names the file of a previewed page, whose own lines mean something only to the app', () => {
    const pane = {
      width: 26,
      height: 3,
      active: true,
      content: [
        line('__TMUXY_WIDGET__:preview'),
        line('__FILE__:note.md'),
        line('__REV__:675514727-33'),
      ],
    };
    const shown = (paneWidget: string | null) =>
      text(
        ereaderView(
          session({
            activeWindowId: wid('@1'),
            windows: [modelWindow(wid('@1'), 1)],
            panes: [modelPane(pid('%1'), wid('@1'), { ...pane, paneWidget })],
          }),
        ),
      ).map((row) => row.trimEnd());

    expect(shown('preview')).toEqual(['Preview: note.md', '', '']);
    // Text a program printed, in a pane that is no preview, is only text.
    expect(shown(null)[1]).toBe('__FILE__:note.md');
  });

  it('draws only the zoomed pane of a zoomed tab, at the origin', () => {
    const view = ereaderView(
      session({
        activeWindowId: wid('@1'),
        windows: [modelWindow(wid('@1'), 1, { zoomed: true })],
        panes: [
          modelPane(pid('%1'), wid('@1'), { width: 2, height: 1, content: [line('no')] }),
          modelPane(pid('%2'), wid('@1'), {
            x: 3,
            width: 3,
            height: 1,
            active: true,
            cursorHidden: true,
            content: [line('yes')],
          }),
        ],
      }),
    );

    expect(text(view)).toEqual(['yes']);
    expect(view.panes).toEqual([{ id: '%2', x: 0, y: 0, width: 3, height: 1 }]);
  });

  it('keeps the rest of a row in its columns after a wide character', () => {
    const view = ereaderView(
      session({
        activeWindowId: wid('@1'),
        windows: [modelWindow(wid('@1'), 1)],
        panes: [
          modelPane(pid('%1'), wid('@1'), {
            width: 4,
            height: 1,
            cursorHidden: true,
            // tmux gives 漢 two cells: the glyph, then a blank it reserves.
            content: [[{ c: '漢' }, { c: ' ' }, { c: 'a' }, { c: 'b' }]],
          }),
        ],
      }),
    );

    expect(text(view)).toEqual(['漢ab']);
  });
});

describe('ereader HTML escaping', () => {
  it('escapes HTML metacharacters so hostile pane text cannot inject markup', () => {
    const payload = `<img src=x onerror="alert('xss')">&<script>alert(1)</script>`;
    const escaped = escapeHtml(payload);
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;&lt;script&gt;alert(1)&lt;/script&gt;',
    );

    const row = document.createElement('div');
    row.innerHTML = runHtml({
      text: payload,
      bold: true,
      underline: false,
      strikethrough: false,
      inverse: false,
      dim: false,
    });
    expect(row.querySelectorAll('img, script')).toHaveLength(0);
    expect(row.textContent).toBe(payload);
  });
});
