import { describe, it, expect, vi, afterEach } from 'vitest';
import { createActor, type AnyActorRef } from 'xstate';
import { createSizeActor } from '../sizeActor';
import { applyFontSize } from '../../../infra/fontSizeManager';
import { STYLESHEET_LOADED_EVENT, applyTheme } from '../../../infra/themeManager';
import {
  PHONE_LANDSCAPE_KEYS,
  PHONE_STATUS_HEIGHT,
  phoneGridSize,
  rootFontPx,
} from '../../../infra/dom/phoneLayout';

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

  it('on a phone asks for 80 × 24 and cuts the cell from the container width', () => {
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
    // FiraCode at the default 15px: a 9px advance, 0.6px per px of type.
    const sizeActor = createSizeActor(() => ({ advance: 9, cellWidth: 9, cellGap: 0 }), {
      phoneLayout: true,
      phoneLandscape: false,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver] = RecordingObserver.live;
    containerObserver.report(366, 300);

    expect(sent).toContainEqual({ type: 'SET_PHONE_LAYOUT', phone: true, landscape: false });
    const cell = sent.filter((e) => e.type === 'SET_CHAR_SIZE').slice(-1)[0];
    expect(cell.gridFontSize).toBeLessThan(8);
    expect((cell.charWidth as number) * 80).toBeCloseTo(366, 6);
    expect(sent.filter((e) => e.type === 'SET_TARGET_SIZE').slice(-1)[0]).toEqual({
      type: 'SET_TARGET_SIZE',
      cols: 80,
      rows: 24,
    });
    actor.stop();
  });

  it('on a phone shrinks cols/rows and enlarges the cell when text or terminal text grows', () => {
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
    const sizeActor = createSizeActor(
      () => {
        const advance = 0.6 * rootFontPx();
        return { advance, cellWidth: advance, cellGap: 0 };
      },
      { phoneLayout: true, phoneLandscape: false },
    );
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver] = RecordingObserver.live;
    containerObserver.report(382, 300);

    const lastOf = (type: string) => sent.filter((e) => e.type === type).slice(-1)[0];
    const normalCell = lastOf('SET_CHAR_SIZE');
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject({ cols: 80, rows: 24 });

    // Make Text Bigger (baseFontSize 15 -> 20)
    applyFontSize(20, 0);
    actor.send({ type: 'REMEASURE' });
    const biggerCell = lastOf('SET_CHAR_SIZE');
    const biggerGrid = phoneGridSize(20);
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject(biggerGrid);
    expect(biggerGrid.cols).toBeLessThan(80);
    expect(biggerCell.gridFontSize as number).toBeGreaterThan(normalCell.gridFontSize as number);
    expect(biggerCell.charWidth as number).toBeGreaterThan(normalCell.charWidth as number);
    expect((biggerCell.charWidth as number) * biggerGrid.cols).toBeCloseTo(382, 6);

    // Make Terminal Text Bigger only (baseFontSize 15, offset +4 -> 19px terminal)
    applyFontSize(15, 4);
    actor.send({ type: 'REMEASURE' });
    const termOnlyCell = lastOf('SET_CHAR_SIZE');
    const termOnlyGrid = phoneGridSize(19);
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject(termOnlyGrid);
    expect(termOnlyCell.gridFontSize as number).toBeGreaterThan(normalCell.gridFontSize as number);

    // Reset back to normal
    applyFontSize(15, 0);
    actor.send({ type: 'REMEASURE' });
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject({ cols: 80, rows: 24 });
    expect(lastOf('SET_CHAR_SIZE')).toEqual(normalCell);

    actor.stop();
    document.documentElement.removeAttribute('style');
  });

  /**
   * Held sideways, the cell is cut from the height: 25 rows (the grid and
   * tmux's line) fill the screen. A keyboard coming up makes the body shorter
   * — the type stays, the terminal scrolls — and leaves a portrait phone
   * portrait however short it gets. Turning the phone is the other layout.
   */
  it('on a phone held sideways cuts the cell from the height, and a keyboard changes neither', () => {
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
    const sizeActor = createSizeActor(() => ({ advance: 9, cellWidth: 9, cellGap: 0 }), {
      phoneLayout: true,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver, bodyObserver] = [...RecordingObserver.live];
    const layout = () => sent.filter((e) => e.type === 'SET_PHONE_LAYOUT').slice(-1)[0];
    const cell = () => sent.filter((e) => e.type === 'SET_CHAR_SIZE').slice(-1)[0];

    bodyObserver.report(844, 390);
    containerObserver.report(470, 383);
    expect(layout()).toEqual({ type: 'SET_PHONE_LAYOUT', phone: true, landscape: true });
    const sideways = cell();
    // 24 rows, the status line, the padding and the keys' row under them.
    const sidewaysHeight =
      (sideways.charHeight as number) * 24 + PHONE_STATUS_HEIGHT + 4 + PHONE_LANDSCAPE_KEYS;
    expect(sidewaysHeight).toBeLessThanOrEqual(390);
    expect(sidewaysHeight).toBeGreaterThan(390 - 25);

    // The keyboard: shorter, the same width.
    bodyObserver.report(844, 190);
    expect(layout()).toMatchObject({ landscape: true });
    expect(cell()).toEqual(sideways);

    // Turned upright, then the keyboard up: portrait, whatever the sides say.
    bodyObserver.report(390, 844);
    containerObserver.report(390, 333);
    expect(layout()).toMatchObject({ landscape: false });
    const upright = cell();
    expect((upright.charWidth as number) * 80).toBeCloseTo(390, 6);
    bodyObserver.report(390, 330);
    expect(layout()).toMatchObject({ landscape: false });
    expect(cell()).toEqual(upright);
    actor.stop();
  });

  /**
   * The tab strip sits above the app body, so a sideways cell cut from the
   * window's height would run its last rows, the status line and the keys
   * off the bottom of the screen by the strip's height.
   */
  it('held sideways, cuts the cell from the app body under the tab strip, not from the window', () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    vi.stubGlobal('innerWidth', 844);
    vi.stubGlobal('innerHeight', 390);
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
    const sizeActor = createSizeActor(() => ({ advance: 9, cellWidth: 9, cellGap: 0 }), {
      phoneLayout: true,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver, bodyObserver] = [...RecordingObserver.live];
    const cell = () => sent.filter((e) => e.type === 'SET_CHAR_SIZE').slice(-1)[0];

    const strip = 36;
    bodyObserver.report(844, 390 - strip);
    containerObserver.report(470, 300);
    const height =
      (cell().charHeight as number) * 24 + PHONE_STATUS_HEIGHT + 4 + PHONE_LANDSCAPE_KEYS;
    expect(height).toBeLessThanOrEqual(390 - strip);
    expect(height).toBeGreaterThan(390 - strip - 25);
    actor.stop();
  });

  it('held sideways, cuts the cell again when the key row empties or comes back', () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    vi.stubGlobal('innerWidth', 844);
    vi.stubGlobal('innerHeight', 354);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    });
    const sent: Array<Record<string, unknown>> = [];
    const parent = { send: (e: Record<string, unknown>) => sent.push(e) } as unknown as AnyActorRef;
    const sizeActor = createSizeActor(() => ({ advance: 9, cellWidth: 9, cellGap: 0 }), {
      phoneLayout: true,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    const cell = () => sent.filter((e) => e.type === 'SET_CHAR_SIZE').slice(-1)[0];
    const withKeys = cell();

    actor.send({ type: 'SET_KEY_ROW', shown: false });
    expect(cell().charHeight).toBeGreaterThan(withKeys.charHeight as number);

    actor.send({ type: 'SET_KEY_ROW', shown: true });
    expect(cell()).toEqual(withKeys);
    actor.stop();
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
