import { describe, it, expect, vi, afterEach } from 'vitest';
import { createActor, type AnyActorRef } from 'xstate';
import { createSizeActor } from '../sizeActor';
import { applyFontSize } from '../../../infra/fontSizeManager';
import {
  PHONE_LANDSCAPE_KEYS,
  PHONE_STATUS_HEIGHT,
  phoneCell,
  phoneGridSize,
  phonePortraitRows,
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

describe('sizeActor on a phone', () => {
  it('asks upright for 80 cols and portrait rows, cuts the cell from width, and ignores keyboard shrink', () => {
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
    const [containerObserver, bodyObserver] = [...RecordingObserver.live];
    bodyObserver.report(390, 814);
    containerObserver.report(382, 300);

    expect(sent).toContainEqual({ type: 'SET_PHONE_LAYOUT', phone: true, landscape: false });
    const cell = sent.filter((e) => e.type === 'SET_CHAR_SIZE').slice(-1)[0];
    expect(cell.gridFontSize).toBeLessThan(8);
    expect((cell.charWidth as number) * 80).toBeCloseTo(382, 6);
    const expectedRows = phonePortraitRows(814, phoneCell(382, 0.6, 80));
    expect(expectedRows).toBeGreaterThan(30);
    expect(sent.filter((e) => e.type === 'SET_TARGET_SIZE').slice(-1)[0]).toEqual({
      type: 'SET_TARGET_SIZE',
      cols: 80,
      rows: expectedRows,
    });

    // Opening the virtual keyboard makes the body shorter at the same width:
    // portrait rows must not shrink or trigger a tmux reflow.
    const countBeforeKeyboard = sent.filter((e) => e.type === 'SET_TARGET_SIZE').length;
    bodyObserver.report(390, 500);
    expect(sent.filter((e) => e.type === 'SET_TARGET_SIZE')).toHaveLength(countBeforeKeyboard);
    actor.stop();
  });

  it('shrinks cols/rows and enlarges the cell when text or terminal text grows', () => {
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
    const [containerObserver, bodyObserver] = [...RecordingObserver.live];
    bodyObserver.report(390, 814);
    containerObserver.report(382, 300);

    const lastOf = (type: string) => sent.filter((e) => e.type === type).slice(-1)[0];
    const expectedPortrait = (fontPx: number) => {
      const cols = phoneGridSize(fontPx).cols;
      return { cols, rows: phonePortraitRows(814, phoneCell(382, 0.6, cols)) };
    };
    const normalTarget = expectedPortrait(15);
    const normalCell = lastOf('SET_CHAR_SIZE');
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject(normalTarget);

    // Make Text Bigger (baseFontSize 15 -> 20)
    applyFontSize(20, 0);
    actor.send({ type: 'REMEASURE' });
    const biggerCell = lastOf('SET_CHAR_SIZE');
    const biggerTarget = expectedPortrait(20);
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject(biggerTarget);
    expect(biggerTarget.cols).toBeLessThan(80);
    expect(biggerTarget.rows).toBeLessThan(normalTarget.rows);
    expect(biggerCell.gridFontSize as number).toBeGreaterThan(normalCell.gridFontSize as number);
    expect(biggerCell.charWidth as number).toBeGreaterThan(normalCell.charWidth as number);
    expect((biggerCell.charWidth as number) * biggerTarget.cols).toBeCloseTo(382, 6);

    // Make Terminal Text Bigger only (baseFontSize 15, offset +4 -> 19px terminal)
    applyFontSize(15, 4);
    actor.send({ type: 'REMEASURE' });
    const termOnlyCell = lastOf('SET_CHAR_SIZE');
    const termOnlyTarget = expectedPortrait(19);
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject(termOnlyTarget);
    expect(termOnlyCell.gridFontSize as number).toBeGreaterThan(normalCell.gridFontSize as number);

    // Reset back to normal
    applyFontSize(15, 0);
    actor.send({ type: 'REMEASURE' });
    expect(lastOf('SET_TARGET_SIZE')).toMatchObject(normalTarget);
    expect(lastOf('SET_CHAR_SIZE')).toEqual(normalCell);

    actor.stop();
    document.documentElement.removeAttribute('style');
  });

  it('upright, gives the key row height to portrait rows when emptied and restores them when back', () => {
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
      phoneLandscape: false,
    });
    const actor = createActor(sizeActor, { input: { parent } }).start();
    actor.send({ type: 'OBSERVE_CONTAINER', element: container });
    const [containerObserver, bodyObserver] = [...RecordingObserver.live];
    bodyObserver.report(390, 814);
    containerObserver.report(382, 300);

    const target = () => sent.filter((e) => e.type === 'SET_TARGET_SIZE').slice(-1)[0];
    const withKeys = target();
    actor.send({ type: 'SET_KEY_ROW', shown: false });
    expect(target().rows as number).toBeGreaterThan(withKeys.rows as number);

    actor.send({ type: 'SET_KEY_ROW', shown: true });
    expect(target()).toEqual(withKeys);
    actor.stop();
  });

  /**
   * Held sideways, the cell is cut from the height: 25 rows (the grid and
   * tmux's line) fill the screen. A keyboard coming up makes the body shorter
   * — the type stays, the terminal scrolls — and leaves a portrait phone
   * portrait however short it gets. Turning the phone is the other layout.
   */
  it('held sideways cuts the cell from the height, and a keyboard changes neither', () => {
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
});
