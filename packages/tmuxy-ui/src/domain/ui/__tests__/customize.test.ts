import { describe, expect, test } from 'vitest';
import { DEFAULT_UI_LAYOUT } from '../defaultLayout';
import type { UiLayout } from '../layout';
import {
  addEdit,
  customizeArea,
  hideEdit,
  moveTargets,
  resetEdit,
  showEdit,
  stepEdit,
} from '../customize';

/** The shipped layout with `change` laid over it. */
function layoutWith(change: Partial<UiLayout>): UiLayout {
  return { ...DEFAULT_UI_LAYOUT, ...change };
}

const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id);

describe('the Customize panel model', () => {
  test('a status area lists its items in order, and what it could take besides', () => {
    const right = customizeArea(DEFAULT_UI_LAYOUT, 'status.right');
    expect(ids(right.rows)).toEqual([
      'core.status.inbox',
      'core.status.host',
      'core.status.session',
    ]);
    expect(right.rows[1]).toMatchObject({ title: 'Host', hidden: false, locked: false });
    const offered = ids(right.unplaced);
    expect(offered).toContain('core.status.clock');
    expect(offered).toContain('core.status.hints');
    expect(offered, 'an action fits a bar').toContain('core.pane.zoom');
    expect(offered, 'placed here already').not.toContain('core.status.host');
    expect(offered, 'a top-bar built-in is drawn only there').not.toContain('core.topbar.menu');
    expect(offered, 'a panel is a sidebar’s').not.toContain('core.panel.tree');
    const hints = right.unplaced.find((r) => r.id === 'core.status.hints');
    expect(hints?.elsewhere).toBe('status.left');
    expect(addEdit('status.right', hints!)).toEqual({
      op: 'move',
      id: 'core.status.hints',
      area: 'status.right',
    });
    const clock = right.unplaced.find((r) => r.id === 'core.status.clock');
    expect(addEdit('status.right', clock!)).toEqual({
      op: 'unhide',
      id: 'core.status.clock',
      area: 'status.right',
    });
  });

  test('hide takes an item out of one bar, but out of every menu, where it stays listed with Show', () => {
    expect(hideEdit('status.right', 'core.status.host')).toEqual({
      op: 'hide',
      id: 'core.status.host',
      area: 'status.right',
    });
    expect(hideEdit('menu.pane', 'core.pane.zoom')).toEqual({ op: 'hide', id: 'core.pane.zoom' });
    expect(showEdit('menu.pane', 'core.pane.zoom')).toEqual({ op: 'unhide', id: 'core.pane.zoom' });

    const zoom = DEFAULT_UI_LAYOUT.items['core.pane.zoom']!;
    const hidden = layoutWith({
      items: { ...DEFAULT_UI_LAYOUT.items, 'core.pane.zoom': { ...zoom, hidden: true } },
    });
    const pane = customizeArea(hidden, 'menu.pane');
    expect(pane.rows.find((r) => r.id === 'core.pane.zoom')?.hidden).toBe(true);
    expect(pane.unplaced, 'a menu offers nothing to add').toEqual([]);
    expect(ids(pane.rows), 'separators are not rows').not.toContain('core.sep.pane-1');
  });

  test('up and down move past the neighbour that is shown, and stop at the ends', () => {
    const items = DEFAULT_UI_LAYOUT.items;
    const host = items['core.status.host']!;
    const layout = layoutWith({
      items: { ...items, 'core.status.host': { ...host, hidden: true } },
    });
    const { rows } = customizeArea(layout, 'status.right');
    expect(stepEdit('status.right', rows, 2, -1)).toEqual({
      op: 'move',
      id: 'core.status.session',
      area: 'status.right',
      before: 'core.status.inbox',
    });
    expect(stepEdit('status.right', rows, 0, 1)).toEqual({
      op: 'move',
      id: 'core.status.inbox',
      area: 'status.right',
      after: 'core.status.session',
    });
    expect(stepEdit('status.right', rows, 0, -1)).toBeNull();
    expect(stepEdit('status.right', rows, 2, 1)).toBeNull();
    expect(stepEdit('status.right', rows, 1, 1), 'a hidden row holds no place').toBeNull();
  });

  test('an item moves only to an area that takes its kind and is not pinned', () => {
    expect(moveTargets(DEFAULT_UI_LAYOUT, 'status.right', 'core.status.host')).toEqual([
      'status.left',
      'status.center',
    ]);
    expect(moveTargets(DEFAULT_UI_LAYOUT, 'topbar.actions', 'core.topbar.new-tab')).toEqual([
      'topbar.left',
      'topbar.right',
    ]);
    expect(
      moveTargets(DEFAULT_UI_LAYOUT, 'sidebar.left', 'core.panel.tree'),
      'the tree draws on the phone’s sheet too',
    ).toEqual(['sidebar.right', 'phone.bottom']);
    expect(
      moveTargets(DEFAULT_UI_LAYOUT, 'sidebar.right', 'core.panel.shell'),
      'a pane panel does not',
    ).toEqual(['sidebar.left']);
    expect(
      moveTargets(DEFAULT_UI_LAYOUT, 'menu.app', 'core.menu.view'),
      'a menu entry only hides',
    ).toEqual([]);
    const pinnedLeft = layoutWith({ pinnedAreas: ['status.left'] });
    expect(moveTargets(pinnedLeft, 'status.right', 'core.status.host')).toEqual(['status.center']);
  });

  test('what ui.toml sets is locked, item by item or the whole area', () => {
    const pinned = layoutWith({ pinned: ['core.status.host'], pinnedAreas: ['status.left'] });
    const right = customizeArea(pinned, 'status.right');
    expect(right.pinned).toBe(false);
    expect(right.rows.map((r) => [r.id, r.locked])).toEqual([
      ['core.status.inbox', false],
      ['core.status.host', true],
      ['core.status.session', false],
    ]);
    const left = customizeArea(pinned, 'status.left');
    expect(left.pinned).toBe(true);
    expect(left.rows.every((r) => r.locked)).toBe(true);
  });

  test('reset forgets one area or all of them', () => {
    expect(resetEdit('topbar.left')).toEqual({ op: 'reset', area: 'topbar.left' });
    expect(resetEdit()).toEqual({ op: 'reset' });
  });
});
