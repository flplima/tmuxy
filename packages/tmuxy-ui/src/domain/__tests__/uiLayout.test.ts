import { describe, expect, it } from 'vitest';
import { Either, Schema } from 'effect';
import {
  EMPTY_UI_LAYOUT,
  UiLayout,
  isUiAreaPinned,
  isUiItemPinned,
  uiAreaItems,
  uiItem,
} from '../ui/layout';

const decode = Schema.decodeUnknownEither(UiLayout);

const wire = {
  areas: {
    'menu.app': ['core.split', 'user.gone', 'core.hidden', 'core.split', 'core.sessions'],
    'status.right': [],
    'area.from-a-newer-host': ['core.split'],
  },
  items: {
    'core.split': { kind: 'action', title: 'Split', action: 'pane.split', args: { dir: 'right' } },
    'core.hidden': { kind: 'action', hidden: true },
    'core.sessions': { kind: 'builtin' },
  },
  pinned: ['core.sessions'],
  pinnedAreas: ['status.right'],
};

describe('the ui-layout payload', () => {
  it('decodes what the host sends and refuses or drops what it never would', () => {
    expect(Either.isRight(decode(wire))).toBe(true);
    // An item under an id the host could not have written is dropped.
    const badId = { ...wire, items: { ...wire.items, 'Core Split': { kind: 'action' } } };
    expect(Either.getOrThrow(decode(badId)).items).not.toHaveProperty('Core Split');
    expect(Either.isLeft(decode({ ...wire, pinned: ['Core Split'] }))).toBe(true);
    const badKind = { ...wire, items: { 'core.split': { kind: 'script' } } };
    expect(Either.isLeft(decode(badKind))).toBe(true);
  });

  it("lists an area's items in order, once, without hidden or unknown ids", () => {
    const layout = Either.getOrThrow(decode(wire));
    const entries = uiAreaItems(layout, 'menu.app');
    expect(entries.map((entry) => entry.id)).toEqual(['core.split', 'core.sessions']);
    expect(entries[0]?.item.title).toBe('Split');
    // The same array while the layout is the same, so a selector does not re-render.
    expect(uiAreaItems(layout, 'menu.app')).toBe(entries);
    expect(uiAreaItems(layout, 'status.right')).toEqual([]);
    expect(uiAreaItems(EMPTY_UI_LAYOUT, 'menu.pane')).toEqual([]);
  });

  it('finds an item by id and says what ui.toml pins', () => {
    const layout = Either.getOrThrow(decode(wire));
    expect(uiItem(layout, 'core.sessions')).toEqual({ kind: 'builtin' });
    expect(uiItem(layout, 'user.gone')).toBeNull();
    expect(uiItem(layout, 'toString')).toBeNull();
    expect(isUiItemPinned(layout, 'core.sessions')).toBe(true);
    expect(isUiItemPinned(layout, 'core.split')).toBe(false);
    expect(isUiAreaPinned(layout, 'status.right')).toBe(true);
    expect(isUiAreaPinned(layout, 'menu.app')).toBe(false);
  });
});
