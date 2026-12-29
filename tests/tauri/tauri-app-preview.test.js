/**
 * A preview page in the desktop app, which has no HTTP server to serve it:
 * `tmuxy open page.html` shows the page in its frame (the shell stages the
 * composed page and the frame loads it from the `tmuxypreview` scheme), and
 * the file beside it, `page.data.json`, reaches the page as `tmuxy.data` and
 * `tmuxy.onData` with no reload (docs/PLUGIN-API-PAGES.md).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTauriTestContext, pressKey, typeKeys } = require('./helpers/wdio-client');
const { TMUXY_CLI } = require('../helpers/config');
const { waitUntil } = require('../helpers/wait');
const { tmuxExec } = require('../helpers/tmux-socket');
const { clickElement, pressChord } = require('./helpers/x-input');

const ctx = createTauriTestContext();

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-desktop-page-'));
});
afterEach(async () => {
  await ctx.afterEachHook();
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A page that draws the value of its data file, taken from `tmuxy.data` when
 * it loads and again from `tmuxy.onData`, and marks itself once at load.
 */
const PAGE = `<!doctype html><html><head><title>Report</title>
<script>
  window.mark = Math.random();
  window.seen = [];
  window.draw = () => {
    document.getElementById('done').textContent = 'done: ' + JSON.stringify(tmuxy.data && tmuxy.data.done);
    document.getElementById('seen').textContent = 'seen: ' + window.seen.length;
  };
  tmuxy.onData((value) => { window.seen.push(value); window.draw(); });
  addEventListener('mousedown', () => tmuxy.emit({ clicked: true }));
</script></head><body style="margin: 0; font-size: 20px">
<p id="done"></p><p id="seen"></p>
<script>window.draw();</script></body></html>\n`;

/** What the app draws for the active pane's page: its frame in the window, and nothing else. */
function frameInWindow(driver) {
  return driver.execute(() => {
    const { activePaneId } = window.app.view();
    const pane = document.querySelector(`.pane-wrapper[data-pane-id="${activePaneId}"]`);
    const frames = pane?.querySelectorAll('iframe.preview-frame:not([data-retired])') ?? [];
    const r = frames[0]?.getBoundingClientRect();
    return {
      frames: frames.length,
      widget: !!pane?.querySelector('.preview'),
      terminal: !!pane?.querySelector('[role="log"]'),
      box: r
        ? {
            width: r.width,
            height: r.height,
            inWindow: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
          }
        : null,
    };
  });
}

/** The element that has the app document's focus, and whether it is the page's frame. */
function focusedElement(driver) {
  return driver.execute(() => ({
    tag: document.activeElement?.tagName ?? null,
    isFrame: document.activeElement === document.querySelector('iframe.preview-frame'),
  }));
}

const activePaneId = (driver) => driver.execute(() => window.app.view().activePaneId);

/** Run `fn` inside the page's frame, then come back to the app's own document. */
async function inPage(driver, fn) {
  const frame = await driver.$('iframe.preview-frame');
  if (!(await frame.isExisting())) return null;
  try {
    await driver.switchFrame(frame);
    return await driver.execute(fn);
  } catch {
    return null;
  } finally {
    await driver.switchFrame(null);
  }
}

/** The page's drawn lines, each with its box, as the user sees them; null while there is no page. */
const drawnLines = (driver) =>
  inPage(driver, () =>
    [...document.querySelectorAll('p')]
      .filter((p) => p.innerText.trim() !== '')
      .map((p) => {
        const r = p.getBoundingClientRect();
        return {
          text: p.innerText,
          width: r.width,
          height: r.height,
          inFrame: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        };
      }),
  );

/** Wait until the page draws `line`, inside its frame; resolves with that line's box. */
async function waitForLine(driver, line) {
  let lines = null;
  return waitUntil(
    async () => {
      lines = await drawnLines(driver);
      return lines?.find((l) => l.text === line);
    },
    {
      what: `the page to draw "${line}"`,
      saw: () => JSON.stringify(lines),
      deadline: 30000,
    },
  );
}

test('tmuxy open page.html draws the page in its frame with its data file, follows a write with no reload, and Ctrl+C after a click in the page gives the terminal back', async () => {
  const { driver } = await ctx.setupApp();
  fs.writeFileSync(path.join(dir, 'page.html'), PAGE);
  fs.writeFileSync(path.join(dir, 'page.data.json'), `${JSON.stringify({ done: 2 })}\n`);

  await typeKeys(driver, `cd ${dir}`);
  await pressKey(driver, 'Enter');
  await typeKeys(driver, `clear; ${TMUXY_CLI} open page.html`);
  await pressKey(driver, 'Enter');

  // Drawn in its frame: the frame is in the window and has a size, and the
  // line of the data file is drawn inside the frame with a size of its own.
  let shown = null;
  await waitUntil(
    async () => {
      shown = await frameInWindow(driver);
      return shown.frames === 1 && shown.box?.height > 0 && shown.box.width > 0;
    },
    { what: "the page's frame to be drawn", saw: () => JSON.stringify(shown), deadline: 30000 },
  );
  expect(shown.box.inWindow).toBe(true);
  expect(shown.widget).toBe(true);
  const line = await waitForLine(driver, 'done: 2');
  expect(line.width).toBeGreaterThan(0);
  expect(line.height).toBeGreaterThan(0);
  expect(line.inFrame).toBe(true);

  // A write to the data file changes the page, which is not loaded again.
  const mark = await inPage(driver, () => window.mark);
  expect(mark).toEqual(expect.any(Number));
  fs.writeFileSync(path.join(dir, 'page.data.json'), `${JSON.stringify({ done: 5 })}\n`);
  await waitForLine(driver, 'done: 5');
  await waitForLine(driver, 'seen: 1');
  await waitUntil(async () => (await inPage(driver, () => window.mark)) === mark, {
    what: `the page to hold the mark it set at load (${mark})`,
  });
  await waitUntil(async () => (await frameInWindow(driver)).frames === 1, {
    what: 'one page frame in the pane',
  });

  // A click in the page and Ctrl+C, both real input on the display. Reading
  // the frame made it the driver's focused frame, which a click inside it
  // would not change; a click on the pane's title takes the focus back to the
  // app first, where a user's keys are. After the click in the page the test
  // switches into no frame and sends no driver key: either moves the focus the
  // driver's way.
  await clickElement(driver, '.pane-tab-title');
  const focusedBefore = await focusedElement(driver);
  expect(focusedBefore.isFrame).toBe(false);
  await clickElement(driver, 'iframe.preview-frame');
  // The click landed in the page: its mousedown handler emitted a line into the pane.
  let capture = '';
  await waitUntil(
    async () =>
      (capture = tmuxExec(`capture-pane -p -t '${await activePaneId(driver)}'`)).includes(
        '{"emit":{"clicked":true}}',
      ),
    {
      what: 'the click to reach the page (its emit in the pane)',
      saw: () => capture,
      deadline: 15000,
    },
  );
  await waitUntil(async () => (await focusedElement(driver)).isFrame, {
    what: 'the page frame to take the focus from the click',
    saw: async () => JSON.stringify(await focusedElement(driver)),
  });
  pressChord('ctrl+c');
  await waitUntil(
    async () => {
      shown = await frameInWindow(driver);
      return !shown.widget && shown.frames === 0 && shown.terminal;
    },
    { what: 'the preview to close', saw: () => JSON.stringify(shown), deadline: 15000 },
  );
  await typeKeys(driver, 'echo CLOSED_$((6*7))');
  await pressKey(driver, 'Enter');
  await waitUntil(
    async () =>
      (await driver.execute(() => document.querySelector('[role="log"]')?.textContent ?? '')).split(
        'CLOSED_42',
      ).length > 1,
    { what: 'the terminal to run a command after the preview', deadline: 15000 },
  );
}, 180000);
