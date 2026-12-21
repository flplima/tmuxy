import { expect, waitFor } from 'storybook/test';
import { appContext } from './storyApp';
export const ctx = appContext;

export const box = (el: Element | null) => {
  if (!el) throw new Error('missing element');
  return el.getBoundingClientRect();
};

/** One finger on `el`: a touch sequence, as the browser would dispatch it. */
export function touch(
  el: Element,
  type: 'touchstart' | 'touchmove' | 'touchend',
  x: number,
  y: number,
) {
  const point = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
  const touches = type === 'touchend' ? [] : [point];
  el.dispatchEvent(
    new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches,
      changedTouches: [point],
      targetTouches: touches,
    }),
  );
}

export function tapAt(el: Element, x: number, y: number) {
  touch(el, 'touchstart', x, y);
  touch(el, 'touchend', x, y);
}

/** A double tap near the active pane's top-left corner: the zoom, or back. */
export function doubleTapTerminal(root: Element) {
  const log = root.querySelector('.phone-pty .pane-active [role="log"]')!;
  const r = box(log);
  tapAt(log, r.left + 12, r.top + 12);
  tapAt(log, r.left + 13, r.top + 13);
}

/**
 * One finger across `el` in real time: `steps` moves `stepMs` apart, so the
 * release speed the app measures is the gesture's own, not however many
 * milliseconds a runner happened to put between events dispatched at once.
 */
export async function swipeTimed(
  el: Element,
  y: number,
  fromX: number,
  toX: number,
  { steps = 6, stepMs = 16 } = {},
) {
  touch(el, 'touchstart', fromX, y);
  for (let i = 1; i <= steps; i++) {
    await new Promise((r) => setTimeout(r, stepMs));
    touch(el, 'touchmove', fromX + ((toX - fromX) * i) / steps, y);
  }
  await new Promise((r) => setTimeout(r, stepMs));
  touch(el, 'touchend', toX, y);
}

/**
 * Wait for the phone's grid to be the one it keeps: the fonts loaded, and the
 * terminal's row height the same on two looks 100ms apart. The first layout
 * is drawn with the fallback font's cell (rows of 13px, say) and redrawn
 * once the font is in (12px), a few milliseconds later on a dev machine and
 * later on a loaded runner. A story that measures the first and acts on the
 * second is off by the difference on every row: a drag of 150px on the bar
 * moved it 115. tests/helpers/phone.js waitForPhoneGrid is the E2E's own.
 */
export async function phoneGridSettled(root: Element) {
  let seen: string | null = null;
  await waitFor(
    () => {
      const pty = root.querySelector('.phone-pty');
      const body = root.querySelector('.app-body-phone');
      expect(document.fonts.status).toBe('loaded');
      expect(pty).not.toBeNull();
      const row = getComputedStyle(pty!).getPropertyValue('--line-height-terminal').trim();
      const rows = body ? getComputedStyle(body).getPropertyValue('--phone-rows').trim() : '';
      const sample = `${row}x${rows}`;
      const before = seen;
      seen = sample;
      expect(row).not.toBe('');
      expect(sample).toBe(before);
    },
    { timeout: 8000, interval: 100 },
  );
}

/**
 * Every line on the phone is a hairline, one device pixel: the key row's top
 * and its grid, the sheet's tab rule, the pane's outline and its header's
 * rule. A border thinner than a device pixel computes as one.
 */
export function expectHairlines(root: Element): void {
  const hair = 1 / window.devicePixelRatio;
  const width = (selector: string, property: string, pseudo?: string) =>
    parseFloat(getComputedStyle(root.querySelector(selector)!, pseudo).getPropertyValue(property));
  const lines = {
    'key row top': width('.key-row', 'border-top-width'),
    'key right': width('.key-row-key', 'border-right-width'),
    'sheet tab rule': width('.phone-tabs', 'border-bottom-width'),
    'pane outline': width('.pane-layout-item', 'outline-width'),
    'header rule': width('.pane-header', 'border-bottom-width', '::after'),
  };
  for (const [line, px] of Object.entries(lines)) {
    expect({ line, px: Math.round(px * 100) / 100 }).toEqual({
      line,
      px: Math.round(hair * 100) / 100,
    });
  }
}
