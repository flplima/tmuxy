/**
 * The top bar, the tabs, the pane headers and the overview cards draw their
 * parts from the layout: with the shipped defaults in the order they always
 * had, and with a user's layer hidden, moved or added to.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppActorContext, AppRuntimeContext } from '../../../machines/appContexts';
import { startApp } from '../../../test/app';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { DEFAULT_UI_LAYOUT } from '../../../domain/ui/defaultLayout';
import type { UiItem, UiLayout } from '../../../domain/ui/layout';
import type { AppMachineContext } from '../../../machines/types/context';
import { textValueKey } from '../../../domain/ui/itemValues';
import { overviewSlots } from '../../../domain/tabOverview';
import { StatusBar } from '../../StatusBar';
import { PaneHeader } from '../../PaneHeader';
import { TabOverviewSlots } from '../../TabOverviewSlot';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const W1 = wid('@1');
const W2 = wid('@2');
const P1 = pid('%1');

const WINDOWS = [
  modelWindow(W1, 0, { name: 'one', active: true }),
  modelWindow(W2, 1, { name: 'two', zoomed: true }),
];
const PANES = [
  modelPane(P1, W1, { active: true, marked: true }),
  modelPane(pid('%2'), W2, { active: true }),
];

/** The shipped defaults with a user's areas and items laid over them. */
const userLayer = (
  areas: Record<string, readonly string[]>,
  items: Record<string, UiItem>,
): UiLayout => ({
  ...DEFAULT_UI_LAYOUT,
  areas: { ...DEFAULT_UI_LAYOUT.areas, ...areas },
  items: { ...DEFAULT_UI_LAYOUT.items, ...items },
});

function mount(node: ReactNode, context: Partial<AppMachineContext> = {}) {
  const actor = startApp({
    context: {
      windows: WINDOWS,
      panes: PANES,
      activeWindowId: W1,
      activePaneId: P1,
      ...context,
    },
  });
  // The app menu only reaches the runtime when an entry runs: none does here.
  const view = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>{node}</AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  return { actor, view };
}

/** The `data-item` of every item under `root`, in document order. */
const itemIds = (root: Element) =>
  [...root.querySelectorAll('[data-item]')].map((el) => el.getAttribute('data-item'));

/** Which of `classes` each element in document order has: the order the user sees. */
const controlsInOrder = (root: Element, classes: readonly string[]) =>
  [...root.querySelectorAll(classes.map((c) => `.${c}`).join(', '))].map(
    (el) => classes.find((c) => el.classList.contains(c)) ?? '',
  );

describe('the top bar areas', () => {
  // A sidebar's title is drawn only while its column is docked.
  it('draw the shipped parts in the order they always had, around the tab list', () => {
    const { view } = mount(<StatusBar />);
    const bar = view.container.querySelector('.statusbar')!;
    expect(itemIds(bar).filter((id) => id?.startsWith('core.topbar.'))).toEqual([
      'core.topbar.menu',
      'core.topbar.left-sidebar',
      'core.topbar.scroll',
      'core.topbar.latency',
      'core.topbar.new-tab',
      'core.topbar.overview',
      'core.topbar.right-sidebar',
    ]);
    expect(
      controlsInOrder(bar, [
        'app-menu-button',
        'sidebar-toggle-left',
        'tab-name',
        'tab-add',
        'tab-overview-toggle',
        'sidebar-toggle-right',
      ]),
    ).toEqual([
      'app-menu-button',
      'sidebar-toggle-left',
      'tab-name',
      'tab-name',
      'tab-add',
      'tab-overview-toggle',
      'sidebar-toggle-right',
    ]);
  });

  it('hide a part and add a button that runs an action', () => {
    const layout = userLayer(
      {
        'topbar.actions': ['core.topbar.scroll', 'core.topbar.new-tab', 'core.topbar.overview'],
        'topbar.left': ['core.topbar.menu', 'user.overview', 'core.topbar.left-sidebar'],
      },
      {
        'user.overview': {
          kind: 'action',
          title: 'Overview',
          icon: 'tabs',
          action: 'core.overview.toggle',
        },
      },
    );
    const { actor, view } = mount(<StatusBar />, { uiLayout: layout });
    const bar = view.container.querySelector('.statusbar')!;
    expect(bar.querySelector('[data-item="core.topbar.latency"]')).toBeNull();
    const button = bar.querySelector<HTMLButtonElement>('[data-item="user.overview"]')!;
    expect(button.getAttribute('data-area')).toBe('topbar.left');
    expect(button.closest('.statusbar-cluster-left')).not.toBeNull();
    expect(actor.getSnapshot().context.tabOverviewOpen).toBe(false);
    fireEvent.click(button);
    expect(actor.getSnapshot().context.tabOverviewOpen).toBe(true);
  });
});

describe('the tab areas', () => {
  it('draw the mark and hint before the title and the badges after, and a text item per tab', () => {
    const layout = userLayer(
      { 'tab.right': ['core.tab.zoom-badge', 'user.zoomed'] },
      { 'user.zoomed': { kind: 'text', text: '#{window_zoomed_flag}', when: 'tab.zoomed' } },
    );
    const { view } = mount(<StatusBar />, {
      uiLayout: layout,
      textItemValues: {
        [textValueKey('user.zoomed', W1)]: 'one-z',
        [textValueKey('user.zoomed', W2)]: 'two-z',
      },
    });
    const [one, two] = view.container.querySelectorAll('[role="tab"]');
    expect(itemIds(one!)).toEqual(['core.tab.state-mark', 'core.tab.jump-hint']);
    expect(controlsInOrder(two!, ['tab-mark', 'tab-name-label', 'tab-flag', 'tab-item'])).toEqual([
      'tab-mark',
      'tab-name-label',
      'tab-flag',
      'tab-item',
    ]);
    expect(two!.querySelector('[data-item="user.zoomed"]')!.textContent).toBe('two-z');
  });
});

describe('the pane header areas', () => {
  it('draw the menu before the title and the flag and close after, and a text item for that pane', () => {
    const layout = userLayer(
      {
        'pane-header.right': [
          'user.path',
          'core.pane-header.marked',
          'core.pane-header.minimize',
          'core.pane-header.close',
        ],
      },
      { 'user.path': { kind: 'text', text: '#{pane_current_path}' } },
    );
    const { view } = mount(<PaneHeader paneId={P1} />, {
      uiLayout: layout,
      textItemValues: { [textValueKey('user.path', P1)]: '/srv/app', 'user.path': 'active' },
    });
    const header = view.container.querySelector('.pane-header')!;
    expect(
      controlsInOrder(header, [
        'pane-header-icon-menu',
        'pane-tab',
        'pane-header-item',
        'pane-header-mark',
        'pane-header-close',
      ]),
    ).toEqual([
      'pane-header-icon-menu',
      'pane-tab',
      'pane-header-item',
      'pane-header-mark',
      'pane-header-close',
    ]);
    expect(header.querySelector('[data-item="user.path"]')!.textContent).toBe('/srv/app');
  });
});

describe('the overview card area', () => {
  it('draws the name and close in each caption, and hides one', () => {
    const slots = overviewSlots(WINDOWS, PANES);
    const reorder = {
      dragging: null,
      dropMarkerAt: null,
      handlePointerDown: () => {},
      handlePointerMove: () => {},
      handlePointerUp: () => null,
      handlePointerCancel: () => {},
    } as never;
    const cards = (uiLayout: UiLayout) =>
      mount(
        <TabOverviewSlots
          slots={slots}
          activeWindowId={W1}
          selected={0}
          frameSize={null}
          charWidth={8}
          charHeight={16}
          reorder={reorder}
          activateSlot={() => {}}
          send={() => {}}
        />,
        { uiLayout },
      ).view;
    const shipped = cards(DEFAULT_UI_LAYOUT);
    const first = shipped.getByTestId(`tab-overview-slot-${W1}`);
    expect(itemIds(first)).toEqual(['core.overview.label', 'core.overview.close']);
    expect(first.querySelector('.tab-overview-slot-label')!.textContent).toBe('1:one');
    shipped.unmount();

    const without = cards(userLayer({ 'overview.card': ['core.overview.label'] }, {}));
    act(() => {});
    expect(without.container.querySelector('.tab-overview-slot-close')).toBeNull();
  });
});
