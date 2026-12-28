import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../../../machines/app/context';
import { pid, wid } from '../../../../test/wire';
import type { AppMachineContext } from '../../../../machines/types/context';
import type { TmuxPane, TmuxWindow } from '../../../../domain/client';
import type { UiItem, UiLayout } from '../../../../domain/ui/layout';
import { itemIds, type MenuEnv } from '../../../../domain/menus/spec';
import { actionRun } from '../../../../machines/actionRuns';
import { appMenuSpec } from '../appMenu';
import { paneMenuSpec } from '../paneMenu';
import { tabMenuSpec } from '../tabMenu';
import { selectionMenuSpec } from '../selectionMenu';
import { DEFAULT_UI_LAYOUT } from '../../../../domain/ui/defaultLayout';
import type { AppMenuNode, AppMenuSpec } from '../actions';

const WEB: MenuEnv = { isDemo: false, isTauri: false, isMac: false };

const pane = (id: string, command = 'bash') =>
  ({ tmuxId: pid(id), windowId: wid('@1'), active: id === '%1', command }) as unknown as TmuxPane;
const win = (id: string) =>
  ({ id: wid(id), index: 1, name: id, windowType: 'tab' }) as unknown as TmuxWindow;

const PLUGINS: AppMachineContext['plugins'] = [
  {
    name: 'notes',
    actions: [{ id: 'open', title: 'Open Notes', menu: 'pane', surface: 'popup' }],
    linkHosts: [],
    textLinks: false,
    guards: [],
  },
];

/** The defaults, with a user's layer applied the way the host resolves one. */
function layout(
  items: Record<string, Partial<UiItem>> = {},
  areas: Record<string, readonly string[]> = {},
  pinned: readonly string[] = [],
): UiLayout {
  const merged: Record<string, UiItem> = { ...DEFAULT_UI_LAYOUT.items };
  for (const [id, keys] of Object.entries(items)) {
    merged[id] = { ...(merged[id] ?? { kind: 'action' }), ...keys } as UiItem;
  }
  return {
    areas: { ...DEFAULT_UI_LAYOUT.areas, ...areas },
    items: merged,
    pinned,
    pinnedAreas: [],
  };
}

function ctx(uiLayout: UiLayout, command = 'bash'): AppMachineContext {
  return {
    ...createInitialContext(),
    activeWindowId: wid('@1'),
    activePaneId: pid('%1'),
    windows: [win('@1'), win('@2')],
    panes: [pane('%1', command), pane('%2')],
    plugins: PLUGINS,
    uiLayout,
  };
}

const find = (spec: AppMenuSpec, id: string): AppMenuNode | undefined => {
  for (const node of spec) {
    if ('id' in node && node.id === id) return node;
    if (node.kind === 'submenu') {
      const inner = find(node.children, id);
      if (inner) return inner;
    }
  }
  return undefined;
};

const contextMenu = (c: AppMachineContext) =>
  paneMenuSpec(c, { paneId: pid('%2'), navigation: false, rename: true });

describe('the menus drawn from the layout', () => {
  it('the defaults the host sends draw what no layout at all draws', () => {
    const none = createInitialContext();
    const sent = ctx(DEFAULT_UI_LAYOUT);
    const base = { ...sent, uiLayout: none.uiLayout };
    expect(appMenuSpec(sent, WEB)).toEqual(appMenuSpec(base, WEB));
    expect(contextMenu(sent)).toEqual(contextMenu(base));
    expect(tabMenuSpec(sent, { windowId: null })).toEqual(tabMenuSpec(base, { windowId: null }));
  });

  it('hides an entry everywhere it is drawn, and a whole submenu', () => {
    const c = ctx(
      layout({ 'core.pane.zoom': { hidden: true }, 'core.menu.debug': { hidden: true } }),
    );
    expect(itemIds(contextMenu(c))).not.toContain('view-zoom');
    const app = appMenuSpec(c, WEB);
    expect(itemIds(app)).not.toContain('view-zoom');
    expect(itemIds(app)).not.toContain('menu-debug');
    expect(itemIds(app)).toContain('pane-split-below');
  });

  it('reorders an area and renames an entry and a submenu', () => {
    const c = ctx(
      layout(
        { 'core.tab.close': { title: 'Close This Tab' }, 'core.menu.view': { title: 'Look' } },
        { 'menu.tab': ['core.tab.close', 'core.sep.tab-1', 'core.tab.new'] },
      ),
    );
    const tab = tabMenuSpec(c, { windowId: wid('@2'), navigation: false });
    expect(itemIds(tab)).toEqual(['tab-close', 'tab-new']);
    expect(find(tab, 'tab-close')).toMatchObject({ label: 'Close This Tab' });
    expect(find(appMenuSpec(c, WEB), 'menu-view')).toMatchObject({ label: 'Look' });
  });

  it('adds an entry naming any action with args, a submenu of the user’s and a separator', () => {
    const c = ctx(
      layout(
        {
          'user.tiled': {
            kind: 'action',
            title: 'Tile Them',
            action: 'core.layout.select',
            args: { layout: 'tiled' },
          },
          'user.tools': {
            kind: 'submenu',
            title: 'Tools',
            items: ['user.tiled', 'user.sep', 'core.font.bigger'],
          },
          'user.sep': { kind: 'separator' },
        },
        { 'menu.app': [...(DEFAULT_UI_LAYOUT.areas['menu.app'] ?? []), 'user.tools'] },
      ),
    );
    const tools = find(appMenuSpec(c, WEB), 'user.tools');
    expect(tools).toMatchObject({ kind: 'submenu', label: 'Tools' });
    const children = tools?.kind === 'submenu' ? tools.children : [];
    expect(children.map((n) => n.kind)).toEqual(['item', 'separator', 'item']);
    expect(children[0]).toMatchObject({
      id: 'user.tiled',
      label: 'Tile Them',
      action: actionRun('core.layout.select', {}, { layout: 'tiled' }),
    });
  });

  it('draws an entry only while its when holds, for the pane the menu is about', () => {
    const items = {
      'user.quit-vim': {
        kind: 'action' as const,
        title: 'Quit Vim',
        action: 'core.pane.close',
        when: 'pane.command == vim',
      },
    };
    const areas = {
      'menu.pane': ['user.quit-vim', ...(DEFAULT_UI_LAYOUT.areas['menu.pane'] ?? [])],
    };
    const inVim = paneMenuSpec(ctx(layout(items, areas), 'vim'), { paneId: pid('%1') });
    expect(itemIds(inVim)[0]).toBe('user.quit-vim');
    const inBash = paneMenuSpec(ctx(layout(items, areas)), { paneId: pid('%1') });
    expect(itemIds(inBash)).not.toContain('user.quit-vim');
  });

  it('places a plugin action anywhere, and the Plugins block then leaves it out', () => {
    const before = ctx(layout());
    expect(itemIds(contextMenu(before))).toContain('plugin:notes:open');
    const placed = ctx(
      layout(
        { 'user.notes': { kind: 'action', action: 'notes.open' } },
        { 'menu.tab': ['user.notes', ...(DEFAULT_UI_LAYOUT.areas['menu.tab'] ?? [])] },
      ),
    );
    const tab = tabMenuSpec(placed, { windowId: null });
    expect(tab[0]).toMatchObject({ id: 'user.notes', label: 'Open Notes', actionId: 'notes.open' });
    expect(itemIds(contextMenu(placed))).not.toContain('pane-plugins');
  });

  it("a plugin's item is checked and greyed out by the tab its menu is about", () => {
    const action = {
      id: 'rows',
      title: 'Rows',
      menu: 'pane' as const,
      surface: 'popup',
      checked: { state: 'on' },
      disabled: { layout: 'main' },
    };
    const base = ctx(
      layout(
        { 'user.rows': { kind: 'action', action: 'notes.rows' } },
        { 'menu.tab': ['user.rows'] },
      ),
    );
    const other = { ...win('@2'), activePaneId: pid('%3'), tabState: { 'notes.on': '1' } };
    const c: AppMachineContext = {
      ...base,
      plugins: [{ ...PLUGINS[0], actions: [action] }],
      windows: [{ ...win('@1'), activePaneId: pid('%1'), layoutName: 'notes.main' }, other],
      panes: [...base.panes, { ...pane('%3'), windowId: wid('@2') }],
    };
    const [active] = tabMenuSpec(c, { windowId: wid('@1') });
    expect(active).toMatchObject({ kind: 'checkbox', checked: false, disabled: true });
    const [background] = tabMenuSpec(c, { windowId: wid('@2') });
    expect(background).toMatchObject({
      kind: 'checkbox',
      checked: true,
      action: { event: { type: 'PLUGIN_ACTION', paneId: '%3' } },
    });
    expect(background).not.toHaveProperty('disabled');
  });

  it('the selection menu reads the layout too', () => {
    const c = ctx(layout({ 'core.selection.send-keys': { hidden: true } }));
    expect(itemIds(selectionMenuSpec(c.plugins, c))).toEqual(['selection-copy']);
  });
});

describe('View > Customize Menus', () => {
  const hideTree = (c: AppMachineContext) => find(appMenuSpec(c, WEB), 'menu-customize-hide');

  it('hides any entry through the state layer, and says which ones ui.toml sets', () => {
    const c = ctx(layout({}, {}, ['core.pane.zoom']));
    const tree = hideTree(c);
    expect(find(tree ? [tree] : [], 'hide-core.pane.split-below')).toMatchObject({
      label: 'Split Pane Below',
      disabled: false,
      action: {
        kind: 'event',
        event: { type: 'EDIT_UI_LAYOUT', op: 'hide', id: 'core.pane.split-below' },
      },
    });
    expect(find(tree ? [tree] : [], 'hide-core.pane.zoom')).toMatchObject({
      label: 'Zoom Pane (set in ui.toml)',
      disabled: true,
    });
    expect(find(appMenuSpec(c, WEB), 'menus-reset')).toMatchObject({
      action: { kind: 'event', event: { type: 'EDIT_UI_LAYOUT', op: 'reset' } },
    });
  });

  it('is not offered in the demo, which keeps no layout', () => {
    expect(find(appMenuSpec(ctx(layout()), { ...WEB, isDemo: true }), 'menu-customize')).toBe(
      undefined,
    );
  });
});
