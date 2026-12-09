/**
 * A tab's start and end: its icon, or its state while it has one, in the
 * icon's slot; its close button at the end, whatever the state. The click is
 * the tab menu's Close, for that tab. jsdom lays nothing out, so the boxes
 * (the tab's width kept, nothing clipped) are the story's and the E2E's
 * (WindowTabs.stories.tsx, tests/2-layout-navigation-tab-close.test.js);
 * here the tab holds the same parts in the same order either way.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../../machines/appContexts';
import { recorder, startApp } from '../../../test/app';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { DEFAULT_UI_LAYOUT } from '../../../domain/ui/defaultLayout';
import { TmuxOp } from '../../../domain/commands';
import { StatusBar } from '../../StatusBar';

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
const P2 = pid('%2');

function mount(paneState: string | undefined) {
  const tmux = recorder();
  const actor = startApp({
    actors: { tmuxStoreActor: tmux.logic },
    context: {
      windows: [
        modelWindow(W1, 0, { name: 'one', active: true }),
        modelWindow(W2, 1, { name: 'two' }),
      ],
      panes: [
        modelPane(P1, W1, { active: true }),
        modelPane(P2, W2, { active: true, ...(paneState ? { paneState } : {}) }),
      ],
      activeWindowId: W1,
      activePaneId: P1,
      uiLayout: DEFAULT_UI_LAYOUT,
    },
  });
  const view = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <StatusBar />
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  const tab = (id: string) => view.container.querySelector(`[role="tab"][data-window-id="${id}"]`)!;
  const closeOf = (id: string) => tab(id).querySelector<HTMLElement>('.tab-close')!;
  /** The tab's parts in order, by class: what takes room in it. */
  const parts = (id: string) =>
    [...tab(id).querySelectorAll('.tab-icon, .tab-name-label, .tab-close')].map(
      (el) => el.classList[0],
    );
  return { actor, tmux, tab, closeOf, parts };
}

describe("a tab's icon slot", () => {
  it('shows the icon while the tab is idle, and no mark', () => {
    const { tab } = mount(undefined);
    const icon = tab(W2).querySelector('.tab-icon')!;
    expect(icon.textContent).toBe('➋');
    expect(icon.closest('[data-area]')!.getAttribute('data-area')).toBe('tab.left');
    expect(icon.closest('.tab-icon-slot')!.hasAttribute('data-state')).toBe(false);
    expect(tab(W2).querySelector('.tab-mark')).toBeNull();
  });

  it("shows a tab's state in its icon's slot, before the title, and keeps its close button", () => {
    const { tab, parts } = mount('error');
    const slot = tab(W2).querySelector('.tab-icon-slot')!;
    expect(slot.getAttribute('data-state')).toBe('error');
    expect(slot.closest('[data-area]')!.getAttribute('data-area')).toBe('tab.left');
    expect(slot.querySelector('.tab-mark.is-error')).not.toBeNull();
    expect(tab(W2).querySelectorAll('.tab-mark')).toHaveLength(1);
    // The icon stays in its box under the mark, so the tab keeps its width.
    expect(slot.querySelector('.tab-icon')!.textContent).toBe('➋');
    expect(parts(W2)).toEqual(['tab-icon', 'tab-name-label', 'tab-close']);
    expect(tab(W2).querySelector('[data-area="tab.right"] .tab-mark')).toBeNull();
    expect(tab(W1).querySelector('.tab-icon-slot')!.hasAttribute('data-state')).toBe(false);
  });

  it('holds the same parts in the same order with a state and without one', () => {
    expect(mount('working').parts(W2)).toEqual(mount(undefined).parts(W2));
  });
});

describe("a tab's close button", () => {
  it("closes that tab through the tab menu's Close, without selecting it", () => {
    const { actor, tmux, closeOf } = mount(undefined);
    const close = closeOf(W2);
    // A pointer shortcut: a tab may hold no control (docs/FEATURES-TABS.md, T5).
    expect(close.getAttribute('aria-hidden')).toBe('true');
    expect(close.closest('[data-item]')!.getAttribute('data-item')).toBe('core.tab.close-button');
    expect(close.closest('[data-area]')!.getAttribute('data-area')).toBe('tab.right');
    fireEvent.click(close);
    expect(tmux.ops()).toContainEqual(TmuxOp.KillWindow({ windowId: W2 }));
    expect(tmux.ops().some((op) => op._tag === 'SelectWindow')).toBe(false);
    expect(actor.getSnapshot().context.activeWindowId).toBe(W1);
  });

  it('is there on a busy tab, and asks first, as the tab menu does', () => {
    const { actor, tmux, closeOf } = mount('working');
    fireEvent.click(closeOf(W2));
    expect(tmux.ops()).toEqual([]);
    expect(actor.getSnapshot().context.pendingClose?.busy.map((p) => p.paneId)).toEqual([P2]);
  });
});
