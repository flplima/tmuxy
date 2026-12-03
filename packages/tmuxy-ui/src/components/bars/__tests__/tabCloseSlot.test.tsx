/**
 * The slot at a tab's end: its close button, or its state while it has one.
 * Which of the two shows is decided in one place (`tabStatePlace`); the click
 * is the tab menu's Close, for that tab.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../../machines/appContexts';
import { recorder, startApp } from '../../../test/app';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { DEFAULT_UI_LAYOUT } from '../../../domain/ui/defaultLayout';
import type { UiLayout } from '../../../domain/ui/layout';
import { TmuxOp } from '../../../domain/commands';
import { StatusBar } from '../../StatusBar';
import { TAB_CLOSE_BUTTON, TAB_STATE_MARK, tabStatePlace } from '../tabStatePlace';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe('tabStatePlace', () => {
  const both = ['core.tab.zoom-badge', TAB_STATE_MARK, TAB_CLOSE_BUTTON];
  it('puts a state in the close button slot when the area holds both', () => {
    expect(tabStatePlace(both, 'working')).toBe('close-slot');
    expect(tabStatePlace(both, 'error')).toBe('close-slot');
  });
  it('draws nothing for an idle tab, nor for a hidden mark', () => {
    expect(tabStatePlace(both, 'idle')).toBe('none');
    expect(tabStatePlace([TAB_CLOSE_BUTTON], 'error')).toBe('none');
  });
  it('draws the mark on its own when the close button is hidden', () => {
    expect(tabStatePlace([TAB_STATE_MARK], 'needs-input')).toBe('own');
  });
});

const W1 = wid('@1');
const W2 = wid('@2');
const P1 = pid('%1');
const P2 = pid('%2');

function mount(paneState: string | undefined, uiLayout: UiLayout = DEFAULT_UI_LAYOUT) {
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
      uiLayout,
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
  return { actor, tmux, view, tab, closeOf };
}

describe('the close slot', () => {
  it("closes that tab through the tab menu's Close, without selecting it", () => {
    const { actor, tmux, closeOf } = mount(undefined);
    const close = closeOf(W2);
    // A pointer shortcut: a tab may hold no control (docs/FEATURES-TABS.md, T5).
    expect(close.getAttribute('aria-hidden')).toBe('true');
    expect(close.closest('[data-item]')!.getAttribute('data-item')).toBe(TAB_CLOSE_BUTTON);
    expect(close.closest('[data-area]')!.getAttribute('data-area')).toBe('tab.right');
    fireEvent.click(close);
    expect(tmux.ops()).toContainEqual(TmuxOp.KillWindow({ windowId: W2 }));
    expect(tmux.ops().some((op) => op._tag === 'SelectWindow')).toBe(false);
    expect(actor.getSnapshot().context.activeWindowId).toBe(W1);
  });

  it('asks first when the tab is at work, as the tab menu does', () => {
    const { actor, tmux, closeOf } = mount('working');
    fireEvent.click(closeOf(W2));
    expect(tmux.ops()).toEqual([]);
    expect(actor.getSnapshot().context.pendingClose?.busy.map((p) => p.paneId)).toEqual([P2]);
  });

  it("shows a tab's state in the button's slot, and the button stays there under it", () => {
    const { tab } = mount('error');
    const slot = tab(W2).querySelector('.tab-end')!;
    expect(slot.getAttribute('data-state')).toBe('error');
    expect(slot.querySelector('.tab-mark.is-error')).not.toBeNull();
    expect(slot.querySelector('.tab-close')).not.toBeNull();
    expect(tab(W2).querySelectorAll('.tab-mark')).toHaveLength(1);
    expect(tab(W1).querySelector('.tab-end')!.hasAttribute('data-state')).toBe(false);
  });

  it('hidden, leaves the state to the mark of its own', () => {
    const layout: UiLayout = {
      ...DEFAULT_UI_LAYOUT,
      areas: {
        ...DEFAULT_UI_LAYOUT.areas,
        'tab.right': ['core.tab.stacked-badge', 'core.tab.zoom-badge', TAB_STATE_MARK],
      },
    };
    const { tab } = mount('working', layout);
    expect(tab(W2).querySelector('.tab-close')).toBeNull();
    expect(
      tab(W2).querySelector(`[data-item="${TAB_STATE_MARK}"] .tab-mark.is-working`),
    ).not.toBeNull();
  });
});
