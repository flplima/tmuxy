import { describe, expect, test } from 'vitest';
import { DEFAULT_UI_LAYOUT } from '../defaultLayout';
import { EMPTY_UI_LAYOUT, type UiItem, type UiLayout } from '../layout';
import { customizeArea, moveTargets } from '../customize';
import { phoneBottomViews, phoneKeys, shownPhoneView } from '../phoneAreas';
import { rowKeyName, rowKeys } from '../../../components/phone/rowKeys';

/** The shipped layout with the phone's areas and some items laid over it. */
function layoutWith(
  areas: Partial<Record<'phone.bottom' | 'phone.keys', string[]>>,
  items: Record<string, UiItem> = {},
): UiLayout {
  return {
    ...DEFAULT_UI_LAYOUT,
    areas: { ...DEFAULT_UI_LAYOUT.areas, ...areas },
    items: { ...DEFAULT_UI_LAYOUT.items, ...items },
  };
}

const ids = (list: readonly { id: string }[]) => list.map((v) => v.id);

describe('phone.bottom', () => {
  test('the defaults are the sheet the phone always had: menu, tree, side pane', () => {
    const views = phoneBottomViews(DEFAULT_UI_LAYOUT);
    expect(views.map((v) => [v.kind, v.title])).toEqual([
      ['menu', 'Menu'],
      ['tree', 'Tree'],
      ['dock', 'Side pane'],
    ]);
    expect(phoneBottomViews(EMPTY_UI_LAYOUT), 'before a host has sent a layout').toBe(views);
  });

  test('the layout hides and reorders the views, and adds a list panel and the tree panel', () => {
    const layout = layoutWith(
      { 'phone.bottom': ['core.phone.dock', 'user.todo', 'core.panel.tree'] },
      { 'user.todo': { kind: 'panel', view: 'list', title: 'Todo', exec: ['./todo'] } },
    );
    const views = phoneBottomViews(layout);
    expect(ids(views)).toEqual(['core.phone.dock', 'user.todo', 'core.panel.tree']);
    expect(views.map((v) => v.kind)).toEqual(['dock', 'list', 'tree']);
    expect(views[1].panel).toMatchObject({ id: 'user.todo', view: 'list', exec: ['./todo'] });
  });

  test('a pane or page panel, or a list with nothing to run, is left out', () => {
    const layout = layoutWith(
      { 'phone.bottom': ['core.panel.shell', 'user.site', 'user.empty', 'core.phone.tree'] },
      {
        'user.site': { kind: 'panel', page: 'site.html' },
        'user.empty': { kind: 'panel', view: 'list' },
      },
    );
    expect(ids(phoneBottomViews(layout))).toEqual(['core.phone.tree']);
  });

  test('the view in front is the one picked while the sheet holds it, else the first', () => {
    const views = phoneBottomViews(layoutWith({ 'phone.bottom': ['core.phone.dock'] }));
    expect(shownPhoneView(views, 'core.phone.dock')?.kind).toBe('dock');
    expect(shownPhoneView(views, 'core.phone.tree')?.kind, 'hidden: the first').toBe('dock');
    expect(shownPhoneView([], 'core.phone.tree')).toBeNull();
  });
});

describe('phone.keys', () => {
  test('the defaults are the twelve keys, in the order the row always had', () => {
    const keys = rowKeys(phoneKeys(DEFAULT_UI_LAYOUT));
    expect(keys.map((k) => k.label)).toEqual([
      'esc',
      'tab',
      'ctrl',
      'alt',
      'prefix',
      '⌨',
      '←',
      '↑',
      '↓',
      '→',
      '⏎',
      'mic',
    ]);
    expect(keys.map((k) => k.press?.kind)).toEqual([
      'key',
      'key',
      'modifier',
      'modifier',
      'prefix',
      'keyboard',
      'key',
      'key',
      'key',
      'key',
      'key',
      'mic',
    ]);
    expect(keys.filter((k) => k.arrow).map((k) => k.label)).toEqual(['←', '↑', '↓', '→']);
    expect(keys.map((k) => rowKeyName(k, 'C-a')).slice(0, 6)).toEqual([
      'Escape',
      'Tab',
      'Control',
      'Alt',
      'Prefix (C-a)',
      'Toggle keyboard (hold to write and send)',
    ]);
  });

  test('a user key runs its action; a key with nothing to show is left out', () => {
    const layout = layoutWith(
      { 'phone.keys': ['core.phone.key.enter', 'user.split', 'user.blank', 'core.phone.key.esc'] },
      {
        'user.split': { kind: 'action', title: 'split', action: 'core.pane.split-right' },
        'user.blank': { kind: 'action', action: 'core.tab.new' },
      },
    );
    const keys = rowKeys(phoneKeys(layout));
    expect(ids(keys)).toEqual(['core.phone.key.enter', 'user.split', 'core.phone.key.esc']);
    expect(keys[1]).toMatchObject({ action: 'core.pane.split-right', press: null, arrow: false });
    expect(rowKeyName(keys[1], 'C-a')).toBe('split');
    expect(keys[0].press).toEqual({ kind: 'key', key: 'Enter' });
  });

  test('an empty area is an empty row', () => {
    expect(phoneKeys(layoutWith({ 'phone.keys': [] }))).toEqual([]);
  });
});

describe('the phone areas in Customize', () => {
  test('the sheet offers what it can draw; the keys offer actions; phone items stay on the phone', () => {
    const bottom = customizeArea(
      layoutWith({ 'phone.bottom': ['core.phone.menu', 'core.phone.tree'] }),
      'phone.bottom',
    );
    expect(ids(bottom.rows)).toEqual(['core.phone.menu', 'core.phone.tree']);
    expect(ids(bottom.unplaced)).toContain('core.phone.dock');
    expect(ids(bottom.unplaced), 'the tree panel draws on the sheet').toContain('core.panel.tree');
    expect(ids(bottom.unplaced), 'a pane panel cannot').not.toContain('core.panel.shell');
    const keys = customizeArea(DEFAULT_UI_LAYOUT, 'phone.keys');
    expect(keys.rows).toHaveLength(12);
    expect(ids(keys.unplaced), 'any action can be a key').toContain('core.pane.zoom');
    expect(moveTargets(DEFAULT_UI_LAYOUT, 'phone.keys', 'core.phone.key.esc')).toEqual([]);
    expect(moveTargets(DEFAULT_UI_LAYOUT, 'status.right', 'core.phone.key.esc')).toEqual([
      'phone.keys',
    ]);
  });
});
