import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recorder, startApp } from '../../../test/app';
import { createSizeActor } from '../../actors/sizeActor';
import {
  phoneCell,
  phoneGridSize,
  phonePortraitRows,
  rootFontPx,
} from '../../../infra/dom/phoneLayout';
import { selectPhoneGridSize } from '../../selectors/layout';
import { modelPane, modelWindow } from '../../../test/model';
import { pid, wid } from '../../../test/wire';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const readCss = (rel: string) => readFileSync(resolve(SRC, rel), 'utf8');

class RecordingObserver {
  static live = new Set<RecordingObserver>();
  constructor(readonly callback: ResizeObserverCallback) {}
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
  document.documentElement.removeAttribute('style');
  localStorage.clear();
});

function mountPhoneApp() {
  vi.stubGlobal('ResizeObserver', RecordingObserver);
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready: new Promise(() => {}) },
  });
  const body = document.createElement('div');
  body.className = 'app-body';
  const container = document.createElement('div');
  body.appendChild(container);

  const tmux = recorder();
  const sizeActor = createSizeActor(
    () => {
      const advance = 0.6 * rootFontPx();
      return { advance, cellWidth: advance, cellGap: 0 };
    },
    { phoneLayout: true, phoneLandscape: false },
  );
  const actor = startApp({
    context: {
      panes: [modelPane(pid('%0'), wid('@0'), { width: 80, height: 24, active: true })],
      windows: [modelWindow(wid('@0'), 0, { active: true })],
      activeWindowId: wid('@0'),
      activePaneId: pid('%0'),
      totalWidth: 80,
      totalHeight: 24,
    },
    actors: { tmuxActor: tmux.logic, sizeActor },
  });
  actor.send({ type: 'OBSERVE_CONTAINER', element: container });
  const [containerObserver, bodyObserver] = [...RecordingObserver.live];
  bodyObserver.report(390, 814);
  containerObserver.report(382, 300);

  const clientSizes = () =>
    tmux.received
      .filter((e) => e.type === 'SET_CLIENT_SIZE')
      .map((e) => ({ cols: e.cols as number, rows: e.rows as number }));

  return { actor, clientSizes };
}

describe('phone terminal text size', () => {
  it('enlarges terminal cells and shrinks tmux columns for both Make Text Bigger and Make Terminal Text Bigger', () => {
    const { actor, clientSizes } = mountPhoneApp();
    const expectedPortrait = (fontPx: number) => {
      const cols = phoneGridSize(fontPx).cols;
      return { cols, rows: phonePortraitRows(814, phoneCell(382, 0.6, cols)) };
    };
    const normal = expectedPortrait(15);
    const initial = actor.getSnapshot().context;
    expect(initial.targetCols).toBe(normal.cols);
    expect(initial.targetRows).toBe(normal.rows);
    expect(selectPhoneGridSize(initial)).toEqual({ cols: 80, rows: 24 });
    const initialFont = initial.gridFontSize!;
    const initialCellWidth = initial.charWidth;

    for (let i = 0; i < 5; i++) actor.send({ type: 'INCREASE_FONT_SIZE' });
    const bigger = actor.getSnapshot().context;
    const biggerTarget = expectedPortrait(20);
    expect(bigger.baseFontSize).toBe(20);
    expect(bigger.targetCols).toBe(biggerTarget.cols);
    expect(bigger.targetCols).toBeLessThan(80);
    expect(bigger.targetRows).toBe(biggerTarget.rows);
    expect(bigger.targetRows).toBeLessThan(normal.rows);
    expect(selectPhoneGridSize(bigger)).toEqual(phoneGridSize(20));
    expect(bigger.gridFontSize!).toBeGreaterThan(initialFont);
    expect(bigger.charWidth).toBeGreaterThan(initialCellWidth);
    expect(clientSizes().slice(-1)[0]).toEqual(biggerTarget);

    actor.send({ type: 'RESET_FONT_SIZE' });
    const reset = actor.getSnapshot().context;
    expect(reset.targetCols).toBe(normal.cols);
    expect(reset.targetRows).toBe(normal.rows);
    expect(reset.gridFontSize).toBe(initialFont);

    for (let i = 0; i < 4; i++) actor.send({ type: 'INCREASE_TERMINAL_FONT_SIZE' });
    const termBigger = actor.getSnapshot().context;
    const termBiggerTarget = expectedPortrait(19);
    expect(termBigger.baseFontSize).toBe(15);
    expect(termBigger.terminalFontOffset).toBe(4);
    expect(termBigger.targetCols).toBe(termBiggerTarget.cols);
    expect(termBigger.targetCols).toBeLessThan(80);
    expect(termBigger.targetRows).toBe(termBiggerTarget.rows);
    expect(termBigger.gridFontSize!).toBeGreaterThan(initialFont);
    expect(termBigger.charWidth).toBeGreaterThan(initialCellWidth);
    expect(clientSizes().slice(-1)[0]).toEqual(termBiggerTarget);

    actor.stop();
  });

  it('keeps the phone status line right side unclipped when left hints or host overflow', () => {
    const statusCss = readCss('components/TmuxStatusBar.css');
    const phoneCss = readCss('styles/phone.css');

    // Left hints yield before pushing the right area ([tmuxy]) off-screen.
    expect(statusCss).toMatch(/\.tmux-statusline-left\s*\{[^}]*flex:\s*0 1 auto;/);
    expect(statusCss).toMatch(/\.tmux-statusline-left\s*\{[^}]*overflow:\s*hidden;/);
    expect(statusCss).toMatch(/\.tmux-statusline-right\s*\{[^}]*flex:\s*0 0 auto;/);
    expect(statusCss).toMatch(/\.tmux-statusline-right\s*\{[^}]*max-width:\s*100%;/);
    expect(statusCss).toMatch(/\.statusline-session\s*\{[^}]*flex-shrink:\s*0;/);
    expect(statusCss).toMatch(/\.statusline-inbox\s*\{[^}]*flex-shrink:\s*0;/);
    expect(statusCss).toMatch(/\.statusline-host\s*\{[^}]*text-overflow:\s*ellipsis;/);

    // Phone status line uses block hints for ellipsis, compact gaps, and flat inbox padding.
    expect(phoneCss).toMatch(/\.phone-pty \.statusline-hints\s*\{[^}]*display:\s*block;/);
    expect(phoneCss).toMatch(/\.phone-pty \.statusline-inbox,/);
    expect(phoneCss).toMatch(
      /\.phone-pty \.tmux-statusline-right\s*\{[^}]*gap:\s*var\(--spacing-md\);/,
    );
  });
});
