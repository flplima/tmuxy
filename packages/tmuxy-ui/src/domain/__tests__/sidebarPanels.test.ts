import { describe, expect, it } from 'vitest';
import { Either, Schema } from 'effect';
import type { UiLayout } from '../ui/layout';
import { DEFAULT_UI_LAYOUT } from '../ui/defaultLayout';
import {
  gonePanes,
  HOST_PANEL,
  isDrawnPanel,
  panelRun,
  paneKeyFor,
  parsePanelPanes,
  placePanelPane,
  shownPanel,
  sidebarPanels,
} from '../ui/panels';
import { panelPlacementCommands } from '../commandHelpers';
import { UiItemValue } from '../ui/itemValues';
import { listKey, listStep, shownListRows } from '../ui/listRows';
import { pid, wid } from '../../test/wire';

const withSidebars = (areas: Record<string, string[]>, items: UiLayout['items']): UiLayout => ({
  ...DEFAULT_UI_LAYOUT,
  areas: { ...DEFAULT_UI_LAYOUT.areas, ...areas },
  items: { ...DEFAULT_UI_LAYOUT.items, ...items },
});

describe('sidebar panels', () => {
  it('are the tree on the left and the shell on the right with no ui.toml', () => {
    const left = sidebarPanels(undefined, 'left');
    const right = sidebarPanels(undefined, 'right');
    expect(left.map((p) => [p.id, p.view])).toEqual([['core.panel.tree', 'builtin']]);
    expect(right.map((p) => [p.id, p.view])).toEqual([['core.panel.shell', 'pane']]);
    expect(isDrawnPanel(left[0])).toBe(true);
    expect(panelRun(right[0], 'tree')).toEqual({ command: null, cwd: 'pane' });
    expect(panelRun(left[0], 'tree')).toEqual({ command: 'tree', cwd: 'pane' });
  });

  it('come from the area in order, leaving out what cannot be drawn, and the pick or the first is shown', () => {
    const layout = withSidebars(
      { 'sidebar.left': ['core.panel.tree', 'user.git', 'user.lazygit', 'user.bad', 'user.page'] },
      {
        'user.git': { kind: 'panel', view: 'list', exec: ['./git.sh'], title: 'Git' },
        'user.lazygit': { kind: 'panel', view: 'pane', exec: ['lazygit', "it's"] },
        // A builtin tmuxy does not have, and a list with nothing to run.
        'user.bad': { kind: 'panel', view: 'builtin' },
        'user.page': { kind: 'panel', view: 'page', page: 'board.html' },
      },
    );
    const panels = sidebarPanels(layout, 'left');
    expect(panels.map((p) => p.id)).toEqual([
      'core.panel.tree',
      'user.git',
      'user.lazygit',
      'user.page',
    ]);
    expect(shownPanel(panels, null).id).toBe('core.panel.tree');
    expect(shownPanel(panels, 'user.git').id).toBe('user.git');
    expect(shownPanel(panels, 'user.gone').id).toBe('core.panel.tree');
    expect(panelRun(panels[2], 'tree').command).toBe("lazygit 'it'\\''s'");
    expect(panelRun(panels[1], 'tree').cwd).toBe('pane');
    expect(panelRun(panels[3], 'tree')).toEqual({
      command: '$TMUXY_DATA_DIR/bin/tmuxy/tmuxy-widget-preview board.html',
      cwd: 'config',
    });
    expect(paneKeyFor('left', panels[1], 'work')).toBe(`left/${HOST_PANEL}/work`);
    expect(paneKeyFor('left', panels[2], 'work')).toBe('left/user.lazygit/work');
  });

  it("of a plugin run tmuxy's launcher with the panel's id, never the plugin's argv or path", () => {
    const layout = withSidebars(
      { 'sidebar.right': ['views.top', 'views.site'] },
      {
        'views.top': { kind: 'panel', view: 'pane', exec: ['bin/top', '-d', '1'] },
        'views.site': { kind: 'panel', page: 'pages/site.html' },
      },
    );
    const [top, site] = sidebarPanels(layout, 'right');
    expect(panelRun(top, 'tree')).toEqual({
      command: '"$TMUXY_DATA_DIR/bin/tmuxy-cli" ui panel-run views.top',
      cwd: 'pane',
    });
    expect(site.view).toBe('page');
    expect(panelRun(site, 'tree').command).toBe(
      '"$TMUXY_DATA_DIR/bin/tmuxy-cli" ui panel-run views.site',
    );
  });

  it('fall back to the default when the area holds none tmuxy can draw', () => {
    const layout = withSidebars({ 'sidebar.right': [] }, {});
    expect(sidebarPanels(layout, 'right').map((p) => p.id)).toEqual(['core.panel.shell']);
  });
});

describe("a pane panel's pane", () => {
  const rows = parsePanelPanes(
    [
      '%1 - ',
      '%4 - left/host/work',
      '%9 stash left/user.lazygit/work',
      '%10 stash ',
      'not a row',
    ].join('\n'),
  );
  const column = { windowId: wid('@3'), current: pid('%4'), fallbackKey: 'left/host/work' };
  const run = { command: 'lazygit', cwd: 'pane' } as const;

  it('is swapped in from the stash when it is parked there, and left alone when shown', () => {
    expect(rows).toHaveLength(4);
    const swap = placePanelPane(rows, column, 'left/user.lazygit/work', run);
    expect(swap && panelPlacementCommands(swap)).toEqual(['swap-pane -d -s %9 -t %4']);
    expect(placePanelPane(rows, column, 'left/host/work', run)).toBeNull();
  });

  it('is started beside the shown one, which goes to the stash, tagged when it was not', () => {
    const untagged = { ...column, current: pid('%1') };
    const start = placePanelPane(rows, untagged, 'left/user.htop/work', run);
    expect(start && panelPlacementCommands(start)).toEqual([
      "set-option -p -t %1 @tmuxy-panel 'left/host/work'",
      "split-window -d -t %1 -- 'lazygit'",
      'break-pane -d -s %1 -t =__tmuxy_stash:',
      "set-option -p -t @3 @tmuxy-panel 'left/user.htop/work'",
    ]);
    const noStash = placePanelPane(
      rows.filter((r) => !r.parked),
      column,
      'left/user.htop/work',
      { command: null, cwd: 'config' },
    );
    expect(noStash && panelPlacementCommands(noStash).slice(0, 2)).toEqual([
      'new-session -d -s __tmuxy_stash -n stash -x 80 -y 24',
      "split-window -d -t %4 -c '#{@tmuxy-config-dir}'",
    ]);
  });
});

describe("a removed plugin's panel pane", () => {
  it('is named for killing, shown or parked, and a user panel, the other side or session is kept', () => {
    const rows = parsePanelPanes(
      [
        '%4 - right/views.top/work',
        '%5 stash right/views.site/work',
        '%6 stash right/user.htop/work',
        '%7 stash right/views.top/other',
        '%8 stash left/views.top/work',
        '%9 stash right/core.panel.shell/work',
        '%10 stash right/views.kept/work',
      ].join('\n'),
    );
    const live = ['right/core.panel.shell/work', 'right/views.kept/work'];
    expect(gonePanes(rows, 'right/core.panel.shell/work', live)).toEqual(['%4', '%5']);
    expect(
      gonePanes(rows, 'right/core.panel.shell/work', [...live, 'right/views.top/work']),
    ).toEqual(['%5']);
  });
});

describe('a list panel', () => {
  const value = Schema.decodeUnknownEither(UiItemValue)({
    text: '',
    rows: [
      { label: 'main', action: 'core.tab.new', badge: '2' },
      {
        label: 'src',
        children: [{ label: 'a.ts' }, { label: 'b.ts', children: [{ label: 'x' }] }],
      },
    ],
  });

  it('decodes the rows the host sends and shows a row’s children once it is opened', () => {
    expect(Either.isRight(value)).toBe(true);
    const rows = Either.getOrThrow(value).rows ?? [];
    expect(shownListRows(rows, new Set()).map((r) => r.key)).toEqual(['0', '1']);
    const opened = shownListRows(rows, new Set(['1', '1.1']));
    expect(opened.map((r) => [r.key, r.depth, r.parent])).toEqual([
      ['0', 0, null],
      ['1', 0, null],
      ['1.0', 1, '1'],
      ['1.1', 1, '1'],
      ['1.1.0', 2, '1.1'],
    ]);
    expect(opened[1].open).toBe(true);
  });

  it('moves, opens, folds and leaves the column as the tree does', () => {
    const rows = shownListRows(Either.getOrThrow(value).rows ?? [], new Set(['1']));
    expect(listStep(rows, 0, 'down', 'left')).toEqual({ kind: 'select', key: '1' });
    expect(listStep(rows, 0, 'up', 'left')).toEqual({ kind: 'select', key: '0' });
    expect(listStep(rows, 0, 'run', 'left')).toEqual({ kind: 'run', row: rows[0] });
    expect(listStep(rows, 3, 'open', 'left')).toEqual({ kind: 'fold', key: '1.1', open: true });
    expect(listStep(rows, 0, 'open', 'left')).toEqual({ kind: 'leave' });
    expect(listStep(rows, 0, 'open', 'right')).toEqual({ kind: 'none' });
    expect(listStep(rows, 1, 'fold', 'left')).toEqual({ kind: 'fold', key: '1', open: false });
    expect(listStep(rows, 2, 'fold', 'left')).toEqual({ kind: 'select', key: '1' });
    expect(listStep(rows, 0, 'fold', 'right')).toEqual({ kind: 'leave' });
    expect(listStep(rows, 0, 'close', 'right')).toEqual({ kind: 'close' });
  });

  it('reads the keys the tree reads', () => {
    expect(['j', 'k', 'Enter', 'l', 'h', 'q', 'x'].map(listKey)).toEqual([
      'down',
      'up',
      'run',
      'open',
      'fold',
      'close',
      null,
    ]);
  });
});
