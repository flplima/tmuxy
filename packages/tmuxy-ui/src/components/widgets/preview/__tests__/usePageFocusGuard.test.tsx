import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MAX_GRABS, usePageFocusGuard } from '../usePageFocusGuard';

const settle = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));

/** One page's frame beside an app field, guarded. */
function guarded(startsActive: boolean) {
  const frame = document.createElement('iframe');
  const field = document.createElement('input');
  const terminal = document.createElement('div');
  terminal.tabIndex = -1;
  document.body.append(frame, field, terminal);
  const framesRef = { current: new Map([['page', frame]]) };
  const onStop = vi.fn();
  const { result, rerender } = renderHook(
    ({ active }) => usePageFocusGuard(framesRef, active, onStop),
    { initialProps: { active: startsActive } },
  );
  /** What the browser does when focus lands in the frame: the window blurs. */
  const focusFrame = () => {
    frame.focus();
    window.dispatchEvent(new Event('blur'));
  };
  return {
    frame,
    field,
    terminal,
    onStop,
    focusFrame,
    press: () => result.current.pressed(frame),
    release: () => result.current.released(),
    setActive: (active: boolean) => rerender({ active }),
    guard: () => result.current,
  };
}

describe('a page that takes the keyboard for itself', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('gives it back to what had it, and is unloaded when it keeps on', async () => {
    const { terminal, onStop, focusFrame } = guarded(false);
    terminal.focus();
    for (let grab = 1; grab <= MAX_GRABS; grab++) {
      expect(onStop).not.toHaveBeenCalled();
      focusFrame();
      await settle();
      expect(document.activeElement).toBe(terminal);
    }
    expect(onStop).toHaveBeenCalledWith('page');
  });

  it('keeps it when the user presses in it, whichever of the press and the focus is heard first', async () => {
    const { frame, terminal, onStop, focusFrame, press } = guarded(false);
    press();
    focusFrame();
    await settle();
    expect(document.activeElement).toBe(frame);
    // The press heard late, once the focus was refused: it is handed back.
    await settle(3000);
    terminal.focus();
    focusFrame();
    await settle();
    expect(document.activeElement).toBe(terminal);
    press();
    await settle();
    expect(document.activeElement).toBe(frame);
    expect(onStop).not.toHaveBeenCalled();
  });

  it('does not read the next key while the user types in the app, unless the pointer is over the page', async () => {
    const { frame, terminal, focusFrame, press } = guarded(false);
    terminal.focus();
    const type = () =>
      terminal.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    type();
    focusFrame();
    await settle(1);
    expect(document.activeElement).toBe(terminal);
    // A tap has no pointer over the page first: its press gets the focus back.
    press();
    await settle();
    expect(document.activeElement).toBe(frame);

    await settle(3000);
    terminal.focus();
    type();
    vi.spyOn(frame, 'matches').mockImplementation((selector) => selector === ':hover');
    focusFrame();
    await settle(20);
    expect(document.activeElement).toBe(frame);
    await settle();
    expect(document.activeElement).toBe(terminal);
  });

  it('waits for a press as long after a page has grabbed as before', async () => {
    const { frame, field, focusFrame, press } = guarded(false);
    field.focus();
    focusFrame();
    await settle();
    expect(document.activeElement).toBe(field);
    const blurred = vi.spyOn(frame, 'blur');
    const taken = vi.spyOn(field, 'focus');
    focusFrame();
    const refocused = vi.spyOn(frame, 'focus');
    await settle(20);
    press();
    await settle();
    expect(document.activeElement).toBe(frame);
    expect(blurred).not.toHaveBeenCalled();
    expect(taken).not.toHaveBeenCalled();
    expect(refocused).not.toHaveBeenCalled();
  });

  it('does not keep it on a press whose pane never got the keyboard', async () => {
    const { frame, focusFrame, press } = guarded(false);
    press();
    focusFrame();
    await settle(3000);
    expect(document.activeElement).not.toBe(frame);
  });

  it('keeps it while its pane holds the keyboard, and loses it with the pane', async () => {
    const { frame, focusFrame, press, setActive } = guarded(true);
    press();
    focusFrame();
    await settle(5000);
    expect(document.activeElement).toBe(frame);
    setActive(false);
    expect(document.activeElement).not.toBe(frame);
    // The press went with the pane.
    focusFrame();
    await settle();
    expect(document.activeElement).not.toBe(frame);
  });

  it('cannot take it from a field of the app, its own pane holding the keyboard', async () => {
    const { field, focusFrame } = guarded(true);
    field.focus();
    focusFrame();
    await settle();
    expect(document.activeElement).toBe(field);
  });

  it('cannot take it back from a chord it sent the app, until a press or its pane is come back to', async () => {
    const { frame, terminal, focusFrame, press, release, setActive } = guarded(true);
    const letGo = () => {
      release();
      terminal.focus();
    };
    letGo();
    focusFrame();
    // At once: the chord's next key is on its way.
    await settle(1);
    expect(document.activeElement).toBe(terminal);
    press();
    focusFrame();
    await settle();
    expect(document.activeElement).toBe(frame);
    letGo();
    setActive(false);
    setActive(true);
    focusFrame();
    await settle();
    expect(document.activeElement).toBe(frame);
  });

  it('gives back what it took while the window was away, once the user returns', async () => {
    const { frame, onStop } = guarded(false);
    vi.mocked(document.hasFocus).mockReturnValue(false);
    frame.focus();
    await settle(5000);
    expect(document.activeElement).toBe(frame);
    vi.mocked(document.hasFocus).mockReturnValue(true);
    await settle(400);
    expect(document.activeElement).not.toBe(frame);
    expect(onStop).not.toHaveBeenCalled();
  });

  it('is one guard across renders, so what listens with it is not set up again', () => {
    const { guard, setActive } = guarded(false);
    const first = guard();
    setActive(true);
    expect(guard()).toBe(first);
  });
});
