/**
 * A phone in a test: its own touch-enabled Chromium context at a phone's
 * viewport, the virtual keyboard, and the check that a box is on screen.
 * Shared by the touch suites (tests/12-touch*.test.js) — with the finger itself: a drag,
 * a swipe, a hold, and the wait for the phone's grid to settle.
 */

const { delay, waitForCondition } = require('./browser');
const { tmuxWindow } = require('./tmux-read');

/** The portrait phone every touch suite starts from. */
const PHONE = { width: 390, height: 844 };

/** The browser context of a touch suite: a touchscreen at `viewport`, drawn at 2x. */
function phoneContext(viewport) {
  return { viewport, hasTouch: true, deviceScaleFactor: 2 };
}

/** Type on the virtual keyboard — into whatever the tap put the focus on. */
async function typeOnVirtualKeyboard(page, text) {
  for (const char of text) {
    await page.keyboard.type(char);
    await delay(15);
  }
}

/**
 * Every box the user should be able to reach has to be inside the screen.
 *
 * Thrown rather than `expect`ed so the geometry reaches the log whole: jest's
 * object diff prints the line that differs and elides the rest, which for a
 * layout that only misbehaves on another machine's fonts leaves "right: false"
 * and no way to tell what produced it.
 */
function expectOnScreen(box, label, width = PHONE.width, diag = {}) {
  const fail = (what) => {
    throw new Error(`${label} ${what}\n${JSON.stringify({ box, ...diag }, null, 2)}`);
  };
  if (!(box.width > 0 && box.height > 0)) fail('is not visible');
  if (!(box.left >= -1)) fail(`starts off the left edge (${box.left})`);
  if (!(box.right <= width + 1)) fail(`runs past the right edge (${box.right} > ${width})`);
}

/** Move one finger from `from` to `to` in `steps`, the way a thumb moves. */
async function drag(page, from, to, steps = 12) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
      ],
    });
    await delay(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Swipe one finger from `fromY` to `toY`. */
async function swipe(page, x, fromY, toY, steps = 12) {
  await drag(page, { x, y: fromY }, { x, y: toY }, steps);
}

/** Swipe one finger sideways, from `fromX` to `toX`. */
async function swipeSideways(page, y, fromX, toX) {
  await drag(page, { x: fromX, y }, { x: toX, y });
}

/**
 * Swipe one finger sideways, pausing half way with the finger still down
 * until `midway(pulled, step)` has had its look — `pulled` how far the finger
 * has come, `step` one move of it (the browser hands the last move over with
 * the next frame, so what is drawn may trail the finger by one) — then
 * finishing the swipe.
 */
async function swipeSidewaysPausing(page, y, fromX, toX, midway) {
  const cdp = await page.context().newCDPSession(page);
  const steps = 12;
  const at = (i) => ({ x: fromX + ((toX - fromX) * i) / steps, y });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] });
  try {
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i)] });
      await delay(16);
      if (i === steps / 2) await midway(at(i).x - fromX, (toX - fromX) / steps);
    }
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
}

/**
 * Two fingers, the way a pinch starts: one lands at `from[0]`, the other at
 * `from[1]` a moment later, both move to `to`, and both lift.
 */
async function pinch(page, from, to, steps = 12) {
  const cdp = await page.context().newCDPSession(page);
  const at = (i) =>
    [0, 1].map((f) => ({
      x: from[f].x + ((to[f].x - from[f].x) * i) / steps,
      y: from[f].y + ((to[f].y - from[f].y) * i) / steps,
      id: f,
    }));
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)[0]] });
    await delay(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
      await delay(16);
    }
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
}

/**
 * Rest one finger at `point`, without moving it, until `until` holds — what
 * the hold was for has happened — then lift it.
 */
async function hold(page, point, until, description) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  try {
    await waitForCondition(page, until, 10000, description);
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
}

/** The centre of a key on the key row. */
async function keyRowCentre(page, label) {
  return page.evaluate((l) => {
    const r = document.querySelector(`[data-key-row="${l}"]`).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, label);
}

/**
 * Two taps on the terminal, close together in time and place: the phone's
 * zoom, on or off. The taps land in the middle of the part of the terminal
 * on screen, whatever the zoom has scrolled.
 */
async function doubleTapTerminal(page) {
  const at = await page.evaluate(() => {
    const r = document.querySelector('.phone-pty').getBoundingClientRect();
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, window.innerHeight);
    const left = Math.max(r.left, 0);
    const right = Math.min(r.right, window.innerWidth);
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  });
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x + 2, at.y + 2);
}

/** A box on screen, or null. */
const boxOf = (page, selector) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  }, selector);

/**
 * Wait for the phone layout's 80-column grid to be the one on screen, with
 * the cell settled: two samples in a row agree on its width.
 */
async function waitForPhoneGrid(page) {
  let previous = null;
  await waitForCondition(
    page,
    async () => {
      const sample = await page.evaluate(() => {
        const pane = document.querySelector('.pane-active [role="log"]');
        const body = document.querySelector('.app-body-phone');
        const view = window.app?.view();
        const tab = view?.activeTabId;
        if (!pane || !body || !tab) return null;
        return {
          ok: document.querySelector('.phone-pty') !== null && document.fonts.status === 'loaded',
          charWidth: parseFloat(getComputedStyle(pane).getPropertyValue('--cell-w')),
          rows: parseInt(getComputedStyle(body).getPropertyValue('--phone-rows'), 10),
          asked: view.askedRows,
          tab,
        };
      });
      // tmux has sized the tab to the 80 columns and rows the phone asked for,
      // and the terminal is drawn that tall.
      if (sample?.ok) {
        const win = tmuxWindow(sample.tab);
        sample.ok = win.width === 80 && win.height === sample.asked && sample.rows === sample.asked;
      }
      const settled =
        sample?.ok && previous?.charWidth === sample.charWidth && previous?.rows === sample.rows;
      previous = sample;
      return settled;
    },
    20000,
    'the phone layout at 80 columns',
  );
}

/** Tap the centre of the first visible element matching `selector` whose text is `text`. */
async function tapText(page, selector, text) {
  const point = await page.evaluate(
    ({ s, t }) => {
      const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === t);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    { s: selector, t: text },
  );
  if (!point) throw new Error(`nothing to tap: ${selector} "${text}"`);
  await page.touchscreen.tap(point.x, point.y);
}

module.exports = {
  PHONE,
  phoneContext,
  typeOnVirtualKeyboard,
  expectOnScreen,
  drag,
  swipe,
  swipeSideways,
  swipeSidewaysPausing,
  pinch,
  hold,
  keyRowCentre,
  doubleTapTerminal,
  boxOf,
  waitForPhoneGrid,
  tapText,
};
