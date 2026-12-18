/**
 * An overlay that took the focus gives it back to the pane when it closes:
 * the command palette, the app menu and the tab overview. Left on the body
 * (or on the overview's toggle), keys still reach the pane through the
 * window's keydown, but text that arrives as input events, an IME commit,
 * dictation or the emoji picker, reaches nothing until the pane is clicked.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../machines/appContexts';
import { startApp } from '../../test/app';
import { modelPane, modelWindow } from '../../test/model';
import { pid, wid } from '../../test/wire';
import { createKeyboardActor } from '../../machines/actors/keyboardActor';
import * as mobileKeyboard from '../../infra/dom/mobileKeyboard';
import { StatusBar } from '../StatusBar';
import { CommandPalette } from '../palette/CommandPalette';
import { TabOverview } from '../TabOverview';

const { getMobileInput } = mobileKeyboard;

const W1 = wid('@1');
const P1 = pid('%1');

beforeAll(() => {
  Element.prototype.getAnimations ??= () => [];
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  // A desktop: the hidden input holds the keyboard (a phone keeps it down).
  vi.spyOn(mobileKeyboard, 'touchIsPrimary').mockReturnValue(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mount() {
  const actor = startApp({
    context: {
      windows: [modelWindow(W1, 0, { name: 'one', active: true })],
      panes: [modelPane(P1, W1, { active: true })],
      activeWindowId: W1,
      activePaneId: P1,
      appFocused: true,
    },
    actors: { keyboardActor: createKeyboardActor() },
  });
  const view = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <StatusBar />
        <CommandPalette />
        <TabOverview />
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  return { actor, view };
}

const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

describe('an overlay closing gives the keyboard back to the pane', () => {
  it('the command palette, closed with Escape', () => {
    const { actor, view } = mount();
    act(() => actor.send({ type: 'TOGGLE_PALETTE', mode: 'all' }));
    expect(document.activeElement).toBe(view.container.querySelector('.command-palette-input'));

    escape();

    expect(actor.getSnapshot().context.palette).toBeNull();
    expect(document.activeElement).toBe(getMobileInput());
    view.unmount();
  });

  it('the app menu, closed with Escape', () => {
    const { view } = mount();
    const button = view.container.querySelector<HTMLElement>('.app-menu-button')!;
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull();

    escape();

    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(getMobileInput());
    view.unmount();
  });

  it('the tab overview, opened from its toggle and closed with Escape', () => {
    const { actor, view } = mount();
    const toggle = view.container.querySelector<HTMLElement>('.tab-overview-toggle')!;
    toggle.focus();
    fireEvent.click(toggle);
    expect(actor.getSnapshot().context.tabOverviewOpen).toBe(true);

    escape();

    expect(actor.getSnapshot().context.tabOverviewOpen).toBe(false);
    expect(document.activeElement).toBe(getMobileInput());
    view.unmount();
  });
});
