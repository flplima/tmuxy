/**
 * A tap in the phone layout: on the terminal it takes the pane, on one of
 * the pane header's controls (its buttons, a group member's tab and its ✕)
 * it is that control's click.
 *
 * The pane's touch handler cancels a tap's `touchend`, so the browser sends
 * no click of its own; jsdom has no Touch, so the events carry their points
 * as plain fields.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePaneTouch } from '../usePaneTouch';
import { pid } from '../../../test/wire';
import { focusMobileInput } from '../../../infra/dom/mobileKeyboard';
import { haptics } from '../../../infra/haptics';
import { HOLD_MS } from '../../phone/touchGesture';
import { hasTextAtCell } from '../../../domain/copyMode';
import { cellLine } from '../../../test/model';
import { wireRow } from '../../../test/cellRows';

vi.mock('../../../infra/dom/mobileKeyboard', () => ({
  focusMobileInput: vi.fn(),
  raiseMobileKeyboard: vi.fn(),
  toggleMobileKeyboard: vi.fn(),
}));
vi.mock('../../../infra/haptics', () => ({ haptics: { trigger: vi.fn() } }));

const PANE = pid('%1');

let wrapper: HTMLDivElement;
let stamp = 0;

beforeEach(() => {
  stamp += 10_000;
  wrapper = document.createElement('div');
  wrapper.innerHTML = `
    <div class="pane-header">
      <button class="pane-header-icon-menu"><span class="face">icon</span></button>
      <div role="tablist">
        <div role="tab" class="pane-tab"><span class="pane-tab-title">Pane %2</span>
          <span class="pane-header-close">✕</span></div>
      </div>
    </div>
    <div class="terminal"><span class="row">$ </span></div>`;
  document.body.appendChild(wrapper);
});

afterEach(() => {
  vi.useRealTimers();
  wrapper.remove();
  vi.clearAllMocks();
});

function mount(
  send = vi.fn(),
  overrides: {
    hasTextAt?: (row: number, col: number) => boolean;
    contentEl?: HTMLDivElement | null;
  } = {},
) {
  const { result } = renderHook(() =>
    usePaneTouch({
      paneId: PANE,
      charWidth: 8,
      charHeight: 16,
      alternateOn: false,
      mouseAnyFlag: false,
      scrollRef: { current: null },
      contentRef: { current: overrides.contentEl ?? null },
      send,
      historySize: 0,
      paneHeight: 24,
      scrollbackOpen: false,
      copyModeActive: false,
      phoneLayout: true,
      phoneZoomed: false,
      holdsKeyboard: false,
      hasTextAt: overrides.hasTextAt,
    }),
  );
  const h = result.current;
  wrapper.addEventListener('touchstart', (e) => h.handleTouchStart(e as TouchEvent));
  wrapper.addEventListener('touchend', (e) => h.handleTouchEnd(e as TouchEvent));
  return send;
}

function touch(
  type: 'touchstart' | 'touchend',
  el: Element,
  x: number,
  y: number,
  timeStamp: number,
) {
  const at = { clientX: x, clientY: y };
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', { value: type === 'touchstart' ? [at] : [] });
  if (type === 'touchend') Object.defineProperty(ev, 'changedTouches', { value: [at] });
  Object.defineProperty(ev, 'timeStamp', { value: timeStamp });
  el.dispatchEvent(ev);
  return ev;
}

/** One finger down and up at the middle of `el`, as the browser delivers it. */
function tap(el: Element, x = 20, y = 10) {
  touch('touchstart', el, x, y, stamp);
  return touch('touchend', el, x, y, stamp + 80);
}

describe('a tap in the phone layout', () => {
  it("is the pane header button's click, not a tap on the terminal", () => {
    const send = mount();
    const menu = wrapper.querySelector('.pane-header-icon-menu')!;
    const clicks: MouseEvent[] = [];
    menu.addEventListener('click', (e) => clicks.push(e as MouseEvent));

    tap(menu.querySelector('.face')!, 33, 7);

    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toMatchObject({ clientX: 33, clientY: 7 });
    expect(send).not.toHaveBeenCalledWith({ type: 'SELECT_PANE', paneId: PANE });
    expect(focusMobileInput).not.toHaveBeenCalled();
  });

  it("is a group member's tab's click, and its ✕'s", () => {
    mount();
    const tab = wrapper.querySelector('[role="tab"]')!;
    const close = wrapper.querySelector('.pane-header-close')!;
    const tabClicks = vi.fn();
    const closeClicks = vi.fn();
    tab.addEventListener('click', tabClicks);
    close.addEventListener('click', closeClicks);

    tap(wrapper.querySelector('.pane-tab-title')!);
    expect(tabClicks).toHaveBeenCalledTimes(1);
    expect(closeClicks).not.toHaveBeenCalled();

    stamp += 10_000;
    tap(close);
    expect(closeClicks).toHaveBeenCalledTimes(1);
  });

  it('on the terminal still takes the pane, with the browser click cancelled', () => {
    const send = mount();
    const clicks = vi.fn();
    wrapper.addEventListener('click', clicks);

    const up = tap(wrapper.querySelector('.row')!);

    expect(up.defaultPrevented).toBe(true);
    expect(send).toHaveBeenCalledWith({ type: 'SELECT_PANE', paneId: PANE });
    expect(focusMobileInput).toHaveBeenCalledWith(PANE);
    expect(clicks).not.toHaveBeenCalled();
  });
});

describe('a long press in the phone layout', () => {
  function mountGrid() {
    const contentEl = wrapper.querySelector<HTMLDivElement>('.terminal')!;
    contentEl.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 320,
        height: 384,
        right: 320,
        bottom: 384,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const rows = [cellLine('$ echo hi'), wireRow('cjk'), []];
    const send = mount(vi.fn(), {
      contentEl,
      hasTextAt: (row, col) => hasTextAtCell(rows[row], col),
    });
    return { contentEl, send };
  }

  it('does not enter copy mode or trigger a tap when held on empty space', () => {
    vi.useFakeTimers();
    const { contentEl, send } = mountGrid();

    // Row 2 is empty; col 1 on row 0 is the space after `$`; col 20 on row 0 is past text.
    for (const [x, y] of [
      [12, 2 * 16 + 4],
      [1 * 8 + 2, 4],
      [20 * 8 + 2, 4],
    ]) {
      touch('touchstart', contentEl, x, y, stamp);
      vi.advanceTimersByTime(HOLD_MS);
      touch('touchend', contentEl, x, y, stamp + HOLD_MS);
      stamp += 10_000;
    }

    expect(send).not.toHaveBeenCalled();
    expect(haptics.trigger).not.toHaveBeenCalled();
    expect(focusMobileInput).not.toHaveBeenCalled();
  });

  it('enters copy mode and word-selects when held on text, including a wide character', () => {
    vi.useFakeTimers();
    const { contentEl, send } = mountGrid();

    // Row 0, col 3 (`c` in `echo`)
    touch('touchstart', contentEl, 3 * 8 + 2, 4, stamp);
    vi.advanceTimersByTime(HOLD_MS);
    touch('touchend', contentEl, 3 * 8 + 2, 4, stamp + HOLD_MS);

    expect(send).toHaveBeenNthCalledWith(1, { type: 'ENTER_COPY_MODE', paneId: PANE });
    expect(send).toHaveBeenNthCalledWith(2, {
      type: 'COPY_MODE_WORD_SELECT',
      paneId: PANE,
      row: 0,
      col: 3,
    });

    send.mockClear();
    stamp += 10_000;

    // Row 1, col 1 (second column of `日` in `日本語abc`)
    touch('touchstart', contentEl, 1 * 8 + 2, 16 + 4, stamp);
    vi.advanceTimersByTime(HOLD_MS);
    touch('touchend', contentEl, 1 * 8 + 2, 16 + 4, stamp + HOLD_MS);

    expect(send).toHaveBeenNthCalledWith(1, { type: 'ENTER_COPY_MODE', paneId: PANE });
    expect(send).toHaveBeenNthCalledWith(2, {
      type: 'COPY_MODE_WORD_SELECT',
      paneId: PANE,
      row: 1,
      col: 1,
    });
  });

  it('still treats a quick tap on empty space as a pane tap', () => {
    vi.useFakeTimers();
    const { contentEl, send } = mountGrid();

    tap(contentEl, 12, 2 * 16 + 4);

    expect(send).toHaveBeenCalledWith({ type: 'SELECT_PANE', paneId: PANE });
    expect(focusMobileInput).toHaveBeenCalledWith(PANE);
  });
});
