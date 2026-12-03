/**
 * Showing a sidebar panel: the pick is the column's window tag for every
 * client, a drawn panel needs nothing of tmux, and a `pane` panel's pane is
 * read for, then swapped in from the stash.
 */
import { describe, it, expect } from 'vitest';
import { pid, wid } from '../../../../test/wire';
import { modelPane, modelUpdate as update, modelWindow } from '../../../../test/model';
import { recorder, startApp } from '../../../../test/app';
import { DEFAULT_UI_LAYOUT } from '../../../../domain/ui/defaultLayout';
import type { UiLayout } from '../../../../domain/ui/layout';
import type { TmuxWindow } from '../../../../domain/client';
import { selectShownPanel } from '../../../selectors/sidebarPanels';

const TAB = wid('@0');
const TREE = wid('@1');

const layout: UiLayout = {
  ...DEFAULT_UI_LAYOUT,
  areas: {
    ...DEFAULT_UI_LAYOUT.areas,
    'sidebar.left': ['core.panel.tree', 'user.rows', 'user.top'],
  },
  items: {
    ...DEFAULT_UI_LAYOUT.items,
    'user.rows': { kind: 'panel', view: 'list', exec: ['./rows.sh'] },
    'user.top': { kind: 'panel', view: 'pane', exec: ['htop'] },
  },
};

const tree = (tag?: string): TmuxWindow =>
  modelWindow(TREE, 1, {
    name: '__sidebar-left',
    windowType: 'sidebar-left',
    ...(tag ? { sidebarPanel: tag } : {}),
  });

const state = (tag?: string) =>
  update(
    [
      modelPane(pid('%0'), TAB, { active: true }),
      modelPane(pid('%1'), TREE, { height: 23, active: true }),
    ],
    [modelWindow(TAB, 0, { name: 'tab', active: true, windowType: 'tab' }), tree(tag)],
    { paneId: pid('%0'), windowId: TAB },
  );

function app() {
  const tmux = recorder();
  const actor = startApp({ actors: { tmuxActor: tmux.logic } });
  actor.send({ type: 'UI_LAYOUT_RECEIVED', layout });
  actor.send(state());
  const shown = () => selectShownPanel(actor.getSnapshot().context, 'left').id;
  return { actor, tmux, shown };
}

describe('showing a sidebar panel', () => {
  it('shows a drawn panel at once and tells every client through the window tag', () => {
    const { actor, tmux, shown } = app();
    expect(shown()).toBe('core.panel.tree');
    actor.send({ type: 'SHOW_SIDEBAR_PANEL', side: 'left', id: 'user.rows' });
    expect(shown()).toBe('user.rows');
    expect(tmux.ops()).toContainEqual(
      expect.objectContaining({ _tag: 'SetWindowTag', tag: 'sidebar-panel', value: 'user.rows' }),
    );
    expect(tmux.received.some((e) => e.type === 'FETCH_PANEL_PANES')).toBe(false);

    // Its echo ends the pick; another client's tag is then what shows.
    actor.send(state('user.rows'));
    expect(actor.getSnapshot().context.sidebars.left.panel ?? null).toBeNull();
    actor.send(state('core.panel.tree'));
    expect(shown()).toBe('core.panel.tree');
  });

  it('swaps a pane panel’s parked pane into the column', () => {
    const { actor, tmux } = app();
    actor.send({ type: 'SHOW_SIDEBAR_PANEL', side: 'left', id: 'user.top' });
    expect(tmux.received).toContainEqual(
      expect.objectContaining({ type: 'FETCH_PANEL_PANES', side: 'left', panelId: 'user.top' }),
    );
    actor.send({
      type: 'PANEL_PANES_LOADED',
      side: 'left',
      panelId: 'user.top',
      rows: [
        { paneId: pid('%1'), parked: false, key: 'left/host/main' },
        { paneId: pid('%7'), parked: true, key: 'left/user.top/main' },
      ],
    });
    expect(tmux.ops()).toContainEqual(
      expect.objectContaining({ _tag: 'PlaceSidebarPanel', current: pid('%1'), parked: pid('%7') }),
    );
  });

  it('ignores an id the side does not have', () => {
    const { actor, tmux, shown } = app();
    actor.send({ type: 'SHOW_SIDEBAR_PANEL', side: 'left', id: 'user.gone' });
    expect(shown()).toBe('core.panel.tree');
    expect(tmux.ops().some((op) => op._tag === 'SetWindowTag')).toBe(false);
  });
});

/**
 * A column whose window says a `pane` panel is shown (a restored session, a
 * reload) gets that panel's pane whichever reaches a fresh client first: the
 * window, or the layout that names the panel. Before its first layout the
 * client knows only the defaults, where the pick is no panel at all.
 */
describe('a column a fresh client finds showing a pane panel', () => {
  const fetched = (tmux: ReturnType<typeof recorder>) =>
    tmux.received.filter((e) => e.type === 'FETCH_PANEL_PANES');

  it('has its pane brought in when the layout arrives after the window', () => {
    const tmux = recorder();
    const actor = startApp({ actors: { tmuxActor: tmux.logic } });
    actor.send(state('user.top'));
    expect(fetched(tmux)).toEqual([]);
    actor.send({ type: 'UI_LAYOUT_RECEIVED', layout });
    expect(fetched(tmux)).toEqual([expect.objectContaining({ side: 'left', panelId: 'user.top' })]);
    // A later layout is not a first sight: it asks for nothing again.
    actor.send({ type: 'UI_LAYOUT_RECEIVED', layout: { ...layout } });
    expect(fetched(tmux)).toHaveLength(1);
  });

  it('has its pane brought in when the window arrives after the layout', () => {
    const tmux = recorder();
    const actor = startApp({ actors: { tmuxActor: tmux.logic } });
    actor.send({ type: 'UI_LAYOUT_RECEIVED', layout });
    actor.send(state('user.top'));
    expect(fetched(tmux)).toEqual([expect.objectContaining({ side: 'left', panelId: 'user.top' })]);
  });
});

/**
 * A plugin removed while its panel is shown: the next layout has no such
 * panel, so the column shows the first one left and asks for the server's
 * panes, to bring that one's pane back and let the lost one's go. A layout
 * that keeps the shown panel asks for nothing.
 */
describe("a column showing a removed plugin's panel", () => {
  const withPlugin: UiLayout = {
    ...layout,
    areas: { ...layout.areas, 'sidebar.left': ['core.panel.tree', 'views.top'] },
    items: { ...layout.items, 'views.top': { kind: 'panel', view: 'pane', exec: ['bin/top'] } },
  };
  const fetched = (tmux: ReturnType<typeof recorder>) =>
    tmux.received.filter((e) => e.type === 'FETCH_PANEL_PANES');

  it('falls back to the first panel and asks to bring its pane back', () => {
    const tmux = recorder();
    const actor = startApp({ actors: { tmuxActor: tmux.logic } });
    actor.send({ type: 'UI_LAYOUT_RECEIVED', layout: withPlugin });
    actor.send(state('views.top'));
    expect(fetched(tmux)).toHaveLength(1);
    actor.send({ type: 'UI_LAYOUT_RECEIVED', layout: { ...withPlugin } });
    expect(fetched(tmux)).toHaveLength(1);
    actor.send({ type: 'UI_LAYOUT_RECEIVED', layout: DEFAULT_UI_LAYOUT });
    expect(selectShownPanel(actor.getSnapshot().context, 'left').id).toBe('core.panel.tree');
    expect(fetched(tmux)).toEqual([
      expect.objectContaining({ panelId: 'views.top' }),
      expect.objectContaining({ side: 'left', panelId: 'core.panel.tree' }),
    ]);
    // The column holds the lost panel's pane: the host's comes back, and it goes.
    actor.send({
      type: 'PANEL_PANES_LOADED',
      side: 'left',
      panelId: 'core.panel.tree',
      rows: [
        { paneId: pid('%1'), parked: false, key: 'left/views.top/main' },
        { paneId: pid('%7'), parked: true, key: 'left/host/main' },
      ],
    });
    const ops = tmux.ops();
    expect(ops).toContainEqual(
      expect.objectContaining({ _tag: 'PlaceSidebarPanel', current: pid('%1'), parked: pid('%7') }),
    );
    expect(ops[ops.length - 1]).toEqual(
      expect.objectContaining({ _tag: 'KillPane', paneId: pid('%1') }),
    );
  });
});
