import { describe, expect, it } from 'vitest';
import { createInitialContext } from '../../../../machines/app/context';
import { pid, wid } from '../../../../test/wire';
import type { AppMachineContext } from '../../../../machines/types/context';
import type { TmuxPane, TmuxWindow } from '../../../../domain/client';
import type { MenuEnv } from '../../../../domain/menus/spec';
import { menuBarSpec } from '../menuBar';
import { appMenuSpec } from '../appMenu';
import { paneMenuSpec } from '../paneMenu';
import { tabMenuSpec } from '../tabMenu';
import { selectionMenuSpec } from '../selectionMenu';
import { windowMenuSpec } from '../windowMenu';
import { sessionSwitcherSpec } from '../sessionSwitcher';
import { reviveItems } from '../../useReviveItems';
import { previewWidget } from '../../../widgets/preview/definition';
import type { AppMenuNode, AppMenuSpec } from '../actions';
import {
  CORE_ACTION_IDS,
  actionDef,
  isCoreActionId,
  menuIdMatches,
} from '../../../../domain/actions/registry';
import { SUBMENU_IDS } from '../../../../domain/actions/manifest';
import { CLIENT_CHORDS, CLIENT_KEYS } from '../../../../domain/keyTables';
import { actionRun } from '../../../../machines/actionRuns';

const ENVS: Record<string, MenuEnv> = {
  web: { isDemo: false, isTauri: false, isMac: false },
  demo: { isDemo: true, isTauri: false, isMac: false },
  linux: { isDemo: false, isTauri: true, isMac: false },
  mac: { isDemo: false, isTauri: true, isMac: true },
};

const pane = (id: string, windowId: string, marked = false) =>
  ({
    tmuxId: pid(id),
    windowId: wid(windowId),
    active: true,
    marked,
    command: 'bash',
  }) as unknown as TmuxPane;
const win = (id: string) =>
  ({ id: wid(id), index: 1, name: id, windowType: 'tab' }) as unknown as TmuxWindow;

/** A context in which every item the menus can offer is offered. */
const CTX: AppMachineContext = {
  ...createInitialContext(),
  activeWindowId: wid('@1'),
  activePaneId: pid('%1'),
  windows: [win('@1'), win('@2')],
  panes: [pane('%1', '@1'), pane('%2', '@1'), pane('%3', '@2')],
  availableThemes: [{ name: 'dracula', displayName: 'Dracula', modes: ['dark', 'light'] }],
  profiles: { names: ['Default', 'Night'], active: 'Night' },
  sessions: [{ sessionName: 'main' }] as unknown as AppMachineContext['sessions'],
  restorableSessions: [{ name: 'old' }] as unknown as AppMachineContext['restorableSessions'],
  servers: [
    { id: 'local', label: 'localhost' },
    { id: 'far', label: 'far' },
  ] as unknown as AppMachineContext['servers'],
  pushState: 'on',
  previewMethods: { [pid('%2')]: [{ name: 'reset', title: 'Reset board', args: [] }] },
  plugins: [
    {
      name: 'notes',
      actions: [
        { id: 'home', title: 'Home', menu: 'app', surface: 'tab' },
        { id: 'open', title: 'Open', menu: 'pane', surface: 'popup' },
        { id: 'keep', title: 'Keep', menu: 'selection', surface: 'popup' },
      ],
      linkHosts: [],
      textLinks: false,
      guards: [],
    },
  ],
};

function everyMenu(): AppMenuSpec[] {
  const specs: AppMenuSpec[] = [];
  const marked = { ...CTX, panes: [pane('%1', '@1', true), pane('%2', '@1')] };
  for (const env of Object.values(ENVS)) {
    const windowMenu = windowMenuSpec(env, {
      windows: [{ index: 1, title: 'one', focused: true }] as never,
      style: 'normal',
    });
    specs.push(
      appMenuSpec(CTX, env, { windowMenu }),
      appMenuSpec(marked, env),
      menuBarSpec(CTX, env, { windowMenu }),
      sessionSwitcherSpec(CTX, env, '', { withNewSession: true }),
      sessionSwitcherSpec(CTX, env, 'fresh', { withNewSession: true }),
    );
  }
  specs.push(
    paneMenuSpec(CTX, {
      paneId: pid('%2'),
      rename: true,
      reviveItems: reviveItems(pid('%2'), 'ok'),
      widgetItems: previewWidget.selectMenuItems?.(CTX, pid('%2'), []) ?? [],
    }),
    tabMenuSpec(CTX, { windowId: wid('@2'), navigation: false }),
    selectionMenuSpec(CTX.plugins),
  );
  return specs;
}

type Leaf = Extract<AppMenuNode, { kind: 'item' | 'checkbox' | 'radio-group' }>;

function walk(spec: AppMenuSpec, leaves: Leaf[], submenus: string[]): void {
  for (const node of spec) {
    if (node.kind === 'submenu') {
      submenus.push(node.id);
      walk(node.children, leaves, submenus);
    } else if (node.kind === 'item' || node.kind === 'checkbox' || node.kind === 'radio-group') {
      leaves.push(node);
    }
  }
}

const leaves: Leaf[] = [];
const submenus: string[] = [];
for (const spec of everyMenu()) walk(spec, leaves, submenus);

describe('the action registry', () => {
  it('names every menu leaf, by an item id its action’s menu id allows', () => {
    for (const leaf of leaves) {
      // A plugin's own action is `<plugin>.<id>`, not a registry entry.
      const plugin = leaf.kind !== 'radio-group' && leaf.data?.['plugin-action'];
      if (plugin) {
        expect(leaf.actionId).toBe(plugin.replace(':', '.'));
        continue;
      }
      expect(leaf.actionId, leaf.id).toBeDefined();
      const id = leaf.actionId ?? '';
      expect(isCoreActionId(id), id).toBe(true);
      if (!isCoreActionId(id)) continue;
      const menu = actionDef(id).menu;
      expect(menu, id).toBeDefined();
      expect(menuIdMatches(menu ?? '', leaf.id), `${leaf.id} under ${menu}`).toBe(true);
    }
  });

  it('every action with a menu id is offered by some menu', () => {
    const offered = new Set(leaves.map((leaf) => leaf.actionId));
    const unoffered = CORE_ACTION_IDS.filter((id) => actionDef(id).menu && !offered.has(id));
    expect(unoffered).toEqual([]);
  });

  it('gives no two actions the same menu id', () => {
    const menus = CORE_ACTION_IDS.flatMap((id) => actionDef(id).menu ?? []);
    expect(new Set(menus).size).toBe(menus.length);
  });

  it('lists every submenu the menus open, the plugins’ and the Hide tree’s aside', () => {
    const named = new Set<string>(SUBMENU_IDS);
    // The Hide tree mirrors the menus, one submenu per menu and submenu.
    const unlisted = [...new Set(submenus)].filter(
      (id) => !named.has(id) && !id.endsWith('-plugins') && !id.startsWith('hide-'),
    );
    expect(unlisted).toEqual([]);
    expect(SUBMENU_IDS.filter((id) => !submenus.includes(id))).toEqual([]);
  });

  it('binds every client key and chord to an action that sends the app machine an event', () => {
    const bound = [
      ...Object.values(CLIENT_KEYS).flatMap((keys) => Object.values(keys)),
      ...Object.keys(CLIENT_CHORDS),
    ];
    for (const id of bound) {
      expect(isCoreActionId(id), id).toBe(true);
      if (isCoreActionId(id)) expect(actionRun(id).kind, id).toBe('event');
    }
  });

  it('runs every action, given the target its scope needs', () => {
    for (const id of CORE_ACTION_IDS) {
      const run = actionRun(id, { paneId: pid('%1'), windowId: wid('@1') }, {});
      expect(['op', 'event', 'local', 'command'], id).toContain(run.kind);
    }
  });

  it('keeps every id in the core namespace and the documented shape', () => {
    for (const id of CORE_ACTION_IDS) expect(id).toMatch(/^core(\.[a-z0-9-]+)+$/);
  });
});
