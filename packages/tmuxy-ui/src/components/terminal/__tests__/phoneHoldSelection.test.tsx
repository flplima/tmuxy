/**
 * Phone long-press selection in a real TerminalPane:
 * - holding on empty space never opens copy mode or shows Copy/Cancel;
 * - holding on text opens copy mode with Copy/Cancel, and tapping Cancel
 *   (including browsers that dispatch mousedown/mouseup before click) exits
 *   copy mode cleanly in both the client and tmux instead of only hiding the
 *   bar.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { AppActorContext, AppRuntimeContext } from '../../../machines/appContexts';
import { recorder, startApp } from '../../../test/app';
import { cellLine, modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';
import { toTmuxCommand } from '../../../domain/commands';
import { HOLD_MS } from '../../phone/touchGesture';
import { COPY_FLASH_MS } from '../../../infra/dom/copyFlash';
import { fakeCopyCommand } from '../../../test/clipboard';
import { TerminalPane } from '../TerminalPane';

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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mountPhonePane() {
  const tmux = recorder();
  const pane = modelPane(P1, W1, {
    active: true,
    width: 40,
    height: 10,
    content: [cellLine('$ echo HOLD_WORD'), cellLine('HOLD_WORD'), [], [], [], [], [], [], [], []],
  });
  const actor = startApp({
    context: {
      phoneLayout: true,
      charWidth: 8,
      charHeight: 16,
      windows: [modelWindow(W1, 0, { name: 'shell', active: true })],
      panes: [pane],
      activeWindowId: W1,
      activePaneId: P1,
      appFocused: true,
    },
    actors: { tmuxActor: tmux.logic },
  });
  const view = render(
    <AppRuntimeContext.Provider value={{} as never}>
      <AppActorContext.Provider value={actor}>
        <TerminalPane paneId={P1} />
      </AppActorContext.Provider>
    </AppRuntimeContext.Provider>,
  );
  const scrollEl = view.container.querySelector<HTMLDivElement>('.pane-scroll-container')!;
  scrollEl.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 320,
      height: 160,
      right: 320,
      bottom: 160,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  const commands = () => tmux.ops().map(toTmuxCommand);
  return { actor, view, scrollEl, commands };
}

function longPress(target: Element, x: number, y: number) {
  const at = { clientX: x, clientY: y };
  const down = new Event('touchstart', { bubbles: true, cancelable: true });
  Object.defineProperty(down, 'touches', { value: [at] });
  Object.defineProperty(down, 'timeStamp', { value: 1000 });
  act(() => {
    target.dispatchEvent(down);
  });
  act(() => {
    vi.advanceTimersByTime(HOLD_MS);
  });
  const up = new Event('touchend', { bubbles: true, cancelable: true });
  Object.defineProperty(up, 'touches', { value: [] });
  Object.defineProperty(up, 'changedTouches', { value: [at] });
  Object.defineProperty(up, 'timeStamp', { value: 1000 + HOLD_MS });
  act(() => {
    target.dispatchEvent(up);
  });
}

/**
 * Tap a button with the full touch -> pointer -> compatibility-mouse -> click
 * chain that WebKit/Safari and mouse-emulated touch deliver.
 */
function tapButton(button: Element) {
  const at = { clientX: 10, clientY: 10 };
  const down = new Event('touchstart', { bubbles: true, cancelable: true });
  Object.defineProperty(down, 'touches', { value: [at] });
  const up = new Event('touchend', { bubbles: true, cancelable: true });
  Object.defineProperty(up, 'touches', { value: [] });
  Object.defineProperty(up, 'changedTouches', { value: [at] });
  act(() => {
    button.dispatchEvent(down);
    button.dispatchEvent(up);
  });
  fireEvent.pointerDown(button, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.mouseDown(button, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerUp(button, { button: 0, clientX: 10, clientY: 10 });
  fireEvent.mouseUp(button, { button: 0, clientX: 10, clientY: 10 });
  // Only dispatch click if the button is still mounted after mouseup: a
  // mouseup that unmounted the bar prevented click from ever reaching it.
  if (button.isConnected) {
    fireEvent.click(button, { button: 0, clientX: 10, clientY: 10 });
  }
}

describe('phone long-press selection in TerminalPane', () => {
  it('holding on empty space does not enter copy mode or show Copy/Cancel', () => {
    vi.useFakeTimers();
    const { actor, view, scrollEl, commands } = mountPhonePane();

    // Row 4 is blank; row 1 col 20 is trailing empty space past `HOLD_WORD`.
    longPress(scrollEl, 12, 4 * 16 + 4);
    longPress(scrollEl, 20 * 8 + 4, 1 * 16 + 4);

    expect(actor.getSnapshot().context.copyModeStates[P1]).toBeUndefined();
    expect(view.container.querySelector('.touch-selection-bar')).toBeNull();
    expect(commands()).toEqual([]);
    view.unmount();
  });

  it('tapping Cancel exits copy mode in both client and tmux even when mouseup precedes click', () => {
    vi.useFakeTimers();
    const { actor, view, scrollEl, commands } = mountPhonePane();

    // Row 1 col 2 (`L` in `HOLD_WORD`).
    longPress(scrollEl, 2 * 8 + 4, 1 * 16 + 4);

    expect(actor.getSnapshot().context.copyModeStates[P1]?.mode).toBe('copy');
    const cancel = view.container.querySelector('[data-touch-selection="cancel"]');
    expect(cancel).not.toBeNull();

    tapButton(cancel!);

    expect(view.container.querySelector('.touch-selection-bar')).toBeNull();
    expect(actor.getSnapshot().context.copyModeStates[P1]).toBeUndefined();
    expect(commands()).toContain('copy-mode -t %1');
    expect(commands()).toContain('send-keys -t %1 -X cancel');
    view.unmount();
  });

  it('tapping Copy copies the word and leaves copy mode even when mouseup precedes click', () => {
    vi.useFakeTimers();
    const copy = fakeCopyCommand();
    const { actor, view, scrollEl, commands } = mountPhonePane();

    longPress(scrollEl, 2 * 8 + 4, 1 * 16 + 4);

    const copyButton = view.container.querySelector('[data-touch-selection="copy"]');
    expect(copyButton).not.toBeNull();

    tapButton(copyButton!);
    copy.restore();

    expect(copy.copied).toEqual(['HOLD_WORD']);
    expect(commands()).toContain('send-keys -t %1 -X cancel');
    act(() => {
      vi.advanceTimersByTime(COPY_FLASH_MS);
    });
    expect(actor.getSnapshot().context.copyModeStates[P1]).toBeUndefined();
    expect(view.container.querySelector('.touch-selection-bar')).toBeNull();
    view.unmount();
  });
});
