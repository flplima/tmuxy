import { describe, expect, test } from 'vitest';
import { DEFAULT_UI_LAYOUT } from '../defaultLayout';
import type { UiAreaId, UiLayout } from '../layout';
import { customizeArea } from '../customize';
import { canDrag, dropEdit, dropTargets, slotAt, type DragSource } from '../customizeDrag';

/** The shipped layout with `change` laid over it. */
function layoutWith(change: Partial<UiLayout>): UiLayout {
  return { ...DEFAULT_UI_LAYOUT, ...change };
}

/** Pick up the row `id` of `area`'s list, or of its "Add an item" list. */
function held(layout: UiLayout, area: UiAreaId, id: string, placed = true): DragSource {
  const model = customizeArea(layout, area);
  const row = (placed ? model.rows : model.unplaced).find((r) => r.id === id);
  if (!row) throw new Error(`${id} is not ${placed ? 'in' : 'offered to'} ${area}`);
  return { area, row, placed };
}

describe('dragging a row in the Customize panel', () => {
  test('a pointer lands in the slot of the first row whose centre is below it', () => {
    const centers = [10, 30, 50];
    expect(slotAt(centers, 0)).toBe(0);
    expect(slotAt(centers, 20)).toBe(1);
    expect(slotAt(centers, 49)).toBe(2);
    expect(slotAt(centers, 80)).toBe(3);
    expect(slotAt([], 5), 'an empty list takes the row first').toBe(0);
  });

  test('a drop inside its own bar reorders it, and one where it was changes nothing', () => {
    const host = held(DEFAULT_UI_LAYOUT, 'status.right', 'core.status.host');
    expect(dropEdit(DEFAULT_UI_LAYOUT, host, 'status.right', 0)).toEqual({
      op: 'move',
      id: 'core.status.host',
      area: 'status.right',
      first: true,
    });
    expect(dropEdit(DEFAULT_UI_LAYOUT, host, 'status.right', 2)).toEqual({
      op: 'move',
      id: 'core.status.host',
      area: 'status.right',
      after: 'core.status.session',
    });
    expect(dropEdit(DEFAULT_UI_LAYOUT, host, 'status.right', 1)).toBeNull();
  });

  test('a drop into another area moves it to that place; an area that refuses it changes nothing', () => {
    const host = held(DEFAULT_UI_LAYOUT, 'status.right', 'core.status.host');
    expect(dropTargets(DEFAULT_UI_LAYOUT, host)).toEqual([
      'status.right',
      'status.left',
      'status.center',
    ]);
    expect(dropEdit(DEFAULT_UI_LAYOUT, host, 'status.left', 1)).toEqual({
      op: 'move',
      id: 'core.status.host',
      area: 'status.left',
      after: 'core.status.hints',
    });
    expect(
      dropEdit(DEFAULT_UI_LAYOUT, host, 'topbar.right', 0),
      'a built-in only within its own bar',
    ).toBeNull();
    expect(dropEdit(DEFAULT_UI_LAYOUT, host, 'menu.app', 0), 'a menu takes no drop').toBeNull();
    const pinned = layoutWith({ pinnedAreas: ['status.left'] });
    expect(dropEdit(pinned, host, 'status.left', 0), 'a list ui.toml sets').toBeNull();
  });

  test('an unplaced row lands where it is dropped, out of the bar it is shown in or put back here', () => {
    const hints = held(DEFAULT_UI_LAYOUT, 'status.right', 'core.status.hints', false);
    expect(dropTargets(DEFAULT_UI_LAYOUT, hints), 'only its own list').toEqual(['status.right']);
    expect(dropEdit(DEFAULT_UI_LAYOUT, hints, 'status.right', 1)).toEqual({
      op: 'move',
      id: 'core.status.hints',
      area: 'status.right',
      after: 'core.status.inbox',
    });
    const clock = held(DEFAULT_UI_LAYOUT, 'status.right', 'core.status.clock', false);
    expect(dropEdit(DEFAULT_UI_LAYOUT, clock, 'status.right', 0)).toEqual({
      op: 'unhide',
      id: 'core.status.clock',
      area: 'status.right',
      first: true,
    });
    expect(dropEdit(DEFAULT_UI_LAYOUT, clock, 'status.left', 0)).toBeNull();
  });

  test('a hidden row is no anchor: the drop goes after the nearest shown row above', () => {
    const items = DEFAULT_UI_LAYOUT.items;
    const layout = layoutWith({
      items: { ...items, 'core.status.host': { ...items['core.status.host']!, hidden: true } },
    });
    const session = held(layout, 'status.right', 'core.status.session');
    expect(dropEdit(layout, session, 'status.right', 2)).toBeNull();
    expect(dropEdit(layout, session, 'status.right', 1)).toEqual({
      op: 'move',
      id: 'core.status.session',
      area: 'status.right',
      after: 'core.status.inbox',
    });
    const host = customizeArea(layout, 'status.right').rows[1]!;
    expect(canDrag('status.right', host), 'Show brings a hidden row back').toBe(false);
  });

  test('what ui.toml sets, a menu entry and the phone keep their limits', () => {
    const pinned = layoutWith({ pinned: ['core.status.host'] });
    const host = customizeArea(pinned, 'status.right').rows[1]!;
    expect(canDrag('status.right', host)).toBe(false);
    const view = customizeArea(DEFAULT_UI_LAYOUT, 'menu.app').rows[0]!;
    expect(canDrag('menu.app', view)).toBe(false);
    const esc = held(DEFAULT_UI_LAYOUT, 'phone.keys', 'core.phone.key.esc');
    expect(dropTargets(DEFAULT_UI_LAYOUT, esc)).toEqual(['phone.keys']);
    expect(dropEdit(DEFAULT_UI_LAYOUT, esc, 'phone.keys', 11)).toEqual({
      op: 'move',
      id: 'core.phone.key.esc',
      area: 'phone.keys',
      after: 'core.phone.key.mic',
    });
  });
});
