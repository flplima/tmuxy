import { describe, it, expect, vi, afterEach } from 'vitest';
import { createActor, type AnyActorRef } from 'xstate';
import { createSizeActor } from '../sizeActor';
import { applyFontSize } from '../../../infra/fontSizeManager';
import { STYLESHEET_LOADED_EVENT, applyTheme } from '../../../infra/themeManager';

class RecordingObserver {
  static live = new Set<RecordingObserver>();
  constructor(readonly callback: ResizeObserverCallback) {}
  /** Report a content box, as a real observer does after layout. */
  report(width: number, height: number) {
    this.callback(
      [{ contentRect: { width, height } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
  observe() {
    RecordingObserver.live.add(this);
  }
  disconnect() {
    RecordingObserver.live.delete(this);
  }
  unobserve() {}
}

afterEach(() => {
  RecordingObserver.live.clear();
  vi.unstubAllGlobals();
});

describe('sizeActor', () => {
  it('stops observing the container and the app body when it stops', () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    });
    const body = document.createElement('div');
    body.className = 'app-body';
    const container = document.createElement('div');
    body.appendChild(container);

    const parent = { send: () => {} } as unknown as AnyActorRef;
    const sizeActor = createSizeActor(() => ({ advance: 8, cellWidth: 8, cellGap: 0 }));
    const actor = createActor(sizeActor, { input: { parent } }).start();

    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    expect(RecordingObserver.live.size).toBe(2);

    actor.stop();
    expect(RecordingObserver.live.size).toBe(0);
  });

  /** A desktop client in a 960x480 container of 8px cells, with what it sent the machine. */
  function observedDesktop() {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    });
    const body = document.createElement('div');
    body.className = 'app-body';
    const container = document.createElement('div');
    body.appendChild(container);
    const sent: Array<Record<string, unknown>> = [];
    const parent = { send: (e: Record<string, unknown>) => sent.push(e) } as unknown as AnyActorRef;
    const sizeActor = createSizeActor(() => ({ advance: 8, cellWidth: 8, cellGap: 0 }), {
      phoneLayout: false,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver] = RecordingObserver.live;
    containerObserver.report(960, 480);
    const targets = () => sent.filter((e) => e.type === 'SET_TARGET_SIZE');
    return { actor, containerObserver, targets };
  }

  it('asks for the size a dragged container comes to rest at, not for each one on the way', () => {
    vi.useFakeTimers();
    try {
      const { actor, containerObserver, targets } = observedDesktop();
      // The first measurement is asked for at once: the state is fetched at it.
      const measured = targets().length;
      const first = targets()[measured - 1];

      // A window edge dragged for a second, a step every 50ms.
      for (let step = 1; step <= 20; step++) {
        containerObserver.report(960 - step * 16, 480);
        vi.advanceTimersByTime(50);
      }
      expect(targets()).toHaveLength(measured);

      vi.advanceTimersByTime(100);
      expect(targets()).toHaveLength(measured + 1);
      const rested = targets()[measured];
      expect(rested.cols).toBe((first.cols as number) - 40);
      expect(rested.rows).toBe(first.rows);
      actor.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('measures the cell again when a theme sheet loads, and asks tmux for the size it now fits', async () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: Promise.resolve() },
    });
    const body = document.createElement('div');
    body.className = 'app-body';
    const container = document.createElement('div');
    body.appendChild(container);
    const sent: Array<Record<string, unknown>> = [];
    const parent = { send: (e: Record<string, unknown>) => sent.push(e) } as unknown as AnyActorRef;
    // The theme's font is narrower: a 10px cell before its sheet, 8px after.
    let cellWidth = 10;
    const sizeActor = createSizeActor(() => ({ advance: cellWidth, cellWidth, cellGap: 0 }), {
      phoneLayout: false,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver] = RecordingObserver.live;
    containerObserver.report(960, 480);
    const lastOf = (type: string) => sent.filter((e) => e.type === type).pop();
    expect(lastOf('SET_CHAR_SIZE')?.charWidth).toBe(10);
    const cols = lastOf('SET_TARGET_SIZE')?.cols as number;

    cellWidth = 8;
    window.dispatchEvent(new Event(STYLESHEET_LOADED_EVENT));
    expect(lastOf('SET_CHAR_SIZE')?.charWidth).toBe(8);
    expect(lastOf('SET_TARGET_SIZE')?.cols).toBeGreaterThan(cols);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Stopped, it listens no more.
    actor.stop();
    cellWidth = 12;
    window.dispatchEvent(new Event(STYLESHEET_LOADED_EVENT));
    await Promise.resolve();
    expect(lastOf('SET_CHAR_SIZE')?.charWidth).toBe(8);
  });

  it('a smaller terminal text is a shorter row: more rows are asked for, even where the cell stays as wide', () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    });
    const container = document.createElement('div');
    document.createElement('div').appendChild(container);
    const sent: Array<Record<string, unknown>> = [];
    const parent = { send: (e: Record<string, unknown>) => sent.push(e) } as unknown as AnyActorRef;
    const sizeActor = createSizeActor(() => ({ advance: 9, cellWidth: 9, cellGap: 0 }), {
      phoneLayout: false,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver] = RecordingObserver.live;
    containerObserver.report(900, 480);
    const lastOf = (type: string) => sent.filter((e) => e.type === type).pop();
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject({ cols: 100, rows: 20 });

    applyFontSize(15, -3);
    actor.send({ type: 'REMEASURE' });
    expect(lastOf('SET_CHAR_SIZE')).toMatchObject({ charHeight: 19 });
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject({ cols: 100, rows: 25 });
    actor.stop();
    document.documentElement.removeAttribute('style');
  });

  // On a page load the theme's sheet is still on its way when the actor
  // starts. A size asked for then left out the padding the sheet brings, and
  // tmux was resized twice: without it, then with it. The padded theme's own
  // font loads after its sheet, and the size is measured in it.
  it('holds the first size until the theme sheets and font are in, and sends their padding before it', async () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    let fontLoaded = () => {};
    const ready = new Promise<void>((resolve) => {
      fontLoaded = resolve;
    });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
    applyTheme('charmmy', 'dark');
    const sheets = [...document.head.querySelectorAll('link[rel="stylesheet"]')];
    expect(sheets).toHaveLength(2);

    const body = document.createElement('div');
    body.className = 'app-body';
    const container = document.createElement('div');
    body.appendChild(container);
    const sent: Array<Record<string, unknown>> = [];
    const parent = { send: (e: Record<string, unknown>) => sent.push(e) } as unknown as AnyActorRef;
    // The fallback font's 9px cell until the theme's 10px one loads.
    let cellWidth = 9;
    const sizeActor = createSizeActor(() => ({ advance: cellWidth, cellWidth, cellGap: 0 }), {
      phoneLayout: false,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver] = RecordingObserver.live;
    containerObserver.report(960, 480);
    const asked = () => sent.filter((e) => e.type === 'SET_TARGET_SIZE');
    expect(asked()).toEqual([]);

    // The theme's sheet: its padding is on the page. custom.css is still out.
    document.documentElement.style.setProperty('--pane-padding', '8px');
    sheets[0].dispatchEvent(new Event('load'));
    expect(asked()).toEqual([]);

    // custom.css fails (there is none): the sheets are settled, the font not.
    sheets[1].dispatchEvent(new Event('error'));
    expect(asked()).toEqual([]);
    cellWidth = 10;
    fontLoaded();
    await ready;
    await Promise.resolve();
    const order = sent.map((e) => e.type).filter((t) => t !== 'SET_CHAR_SIZE');
    expect(order.slice(-2)).toEqual(['SET_PANE_PADDING', 'SET_TARGET_SIZE']);
    expect(sent.filter((e) => e.type === 'SET_PANE_PADDING')).toEqual([
      { type: 'SET_PANE_PADDING', padding: 8 },
    ]);
    // 960px of 10px cells.
    expect(asked()).toEqual([{ type: 'SET_TARGET_SIZE', cols: 96, rows: expect.any(Number) }]);

    actor.stop();
    document.documentElement.style.removeProperty('--pane-padding');
    for (const sheet of sheets) sheet.remove();
  });

  it('sends an unchanged size again when asked to, and says it is a resend', () => {
    const { actor, targets } = observedDesktop();
    const before = targets().length;
    const last = targets()[before - 1];
    actor.send({ type: 'RESEND_SIZE' });
    expect(targets().slice(before)).toEqual([{ ...last, resend: true }]);
    actor.stop();
  });
});
