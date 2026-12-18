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
  wrapper.remove();
  vi.clearAllMocks();
});

function mount(send = vi.fn()) {
  const { result } = renderHook(() =>
    usePaneTouch({
      paneId: PANE,
      charWidth: 8,
      charHeight: 16,
      alternateOn: false,
      mouseAnyFlag: false,
      scrollRef: { current: null },
      contentRef: { current: null },
      send,
      historySize: 0,
      paneHeight: 24,
      scrollbackOpen: false,
      copyModeActive: false,
      phoneLayout: true,
      phoneZoomed: false,
      holdsKeyboard: false,
    }),
  );
  const h = result.current;
  wrapper.addEventListener('touchstart', (e) => h.handleTouchStart(e as TouchEvent));
  wrapper.addEventListener('touchend', (e) => h.handleTouchEnd(e as TouchEvent));
  return send;
}

/** One finger down and up at the middle of `el`, as the browser delivers it. */
function tap(el: Element, x = 20, y = 10) {
  const at = { clientX: x, clientY: y };
  const down = new Event('touchstart', { bubbles: true, cancelable: true });
  Object.defineProperty(down, 'touches', { value: [at] });
  Object.defineProperty(down, 'timeStamp', { value: stamp });
  el.dispatchEvent(down);
  const up = new Event('touchend', { bubbles: true, cancelable: true });
  Object.defineProperty(up, 'touches', { value: [] });
  Object.defineProperty(up, 'changedTouches', { value: [at] });
  Object.defineProperty(up, 'timeStamp', { value: stamp + 80 });
  el.dispatchEvent(up);
  return up;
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
