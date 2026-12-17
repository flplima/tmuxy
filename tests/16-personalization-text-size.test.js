/**
 * Text size E2E Tests
 *
 * The panes' text has a size of its own beside the app's: View > Make Terminal
 * Text Smaller fits more columns into the same window and leaves the tabs,
 * the pane headers' text, the sidebar and the status line as they were. The
 * rows follow the text, so it fits more lines too.
 */

const { isDeepStrictEqual } = require('util');
const {
  describeE2E,
  openSession,
  waitForCondition,
  clickMenuItem,
  runCommand,
  getTerminalText,
  settled,
} = require('./helpers');

/** What is drawn on screen: type sizes in px, and the boxes of the chrome. */
const drawn = (page) =>
  page.evaluate(() => {
    const first = (selector) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`nothing drawn for ${selector}`);
      return el;
    };
    const type = (selector) => parseFloat(getComputedStyle(first(selector)).fontSize);
    const box = (selector) => {
      const r = first(selector).getBoundingClientRect();
      return [r.width, r.height].map(Math.round);
    };
    return {
      terminal: type('.pane-active .terminal-content'),
      chrome: {
        header: type('.pane-active .pane-header'),
        tab: type('.tab-name'),
        statusLine: [type('.tmux-status-bar'), box('.tmux-status-bar')],
        sidebar: box('.sidebar-column-left'),
      },
    };
  });

const CHROME = { what: "the chrome's sizes" };
const SIZE = /size=(\d+)x(\d+)\./;

/**
 * The active pane's rows on screen: the height of its header, how tall its
 * text rows are, and whether the last one ends inside the pane.
 */
const rowsDrawn = (page) =>
  page.evaluate(() => {
    const pane = document.querySelector('.pane-layout-item.pane-active');
    const lines = [...pane.querySelectorAll('.terminal-line')].map((l) =>
      l.getBoundingClientRect(),
    );
    return {
      header: pane.querySelector('.pane-header').getBoundingClientRect().height,
      heights: [...new Set(lines.map((r) => r.height))],
      inside: lines.at(-1).bottom <= pane.getBoundingClientRect().bottom + 1,
    };
  });
/** Every row `px` tall, the header's included. */
const rowsOf = (px) => ({ header: px, heights: [px], inside: true });

describeE2E('Scenario 31t: the text size', {}, (ctx) => {
  afterEach(
    () =>
      ctx.page.evaluate(() => {
        localStorage.removeItem('tmuxy-font-size');
        localStorage.removeItem('tmuxy-terminal-font-offset');
      }),
    ctx.hookTimeout,
  );

  test('the terminal text alone gets smaller, with more columns and lines and the same chrome; both move together, and it outlives a reload', async () => {
    const { page } = ctx;
    const sized = (terminal, what) =>
      waitForCondition(
        page,
        async () => (await drawn(page)).terminal === terminal,
        10000,
        async () => `${what}; the page shows ${JSON.stringify(await drawn(page))}`,
      );
    const chrome = async () => (await drawn(page)).chrome;
    /** The columns and lines a program in the pane is told, once `enough` takes them. */
    const sizeWhere = async (enough, what) => {
      let size = { cols: 0, lines: 0 };
      await waitForCondition(
        page,
        async () => {
          await runCommand(page, 'clear; echo "size=$(tput cols)x$(tput lines)."', 'size=');
          const [, cols = 0, lines = 0] = (await getTerminalText(page)).match(SIZE) ?? [];
          size = { cols: Number(cols), lines: Number(lines) };
          return enough(size);
        },
        20000,
        () => `${what}; the pane has ${JSON.stringify(size)}`,
      );
      return size;
    };
    const rowsAre = (px, what) =>
      waitForCondition(
        page,
        async () => isDeepStrictEqual(await rowsDrawn(page), rowsOf(px)),
        10000,
        async () => `${what}; the pane draws ${JSON.stringify(await rowsDrawn(page))}`,
      );

    await ctx.setupPage();
    await page.getByRole('button', { name: 'Toggle tree sidebar' }).click();
    await page.waitForSelector('.sidebar-column-left', { timeout: 10000 });
    await sized(15, 'the default size');
    const before = await drawn(page);
    await rowsAre(24, 'rows of 24px');
    const size = await sizeWhere(({ cols }) => cols > 0, 'the pane to have a size');

    for (const size of [14, 13, 12]) {
      await clickMenuItem(page, ['View', 'Make Terminal Text Smaller']);
      await sized(size, `the terminal text to be ${size}px`);
    }
    expect(await settled(chrome, CHROME)).toEqual(before.chrome);
    await sizeWhere(
      ({ cols, lines }) => cols > size.cols && lines > size.lines,
      `more columns and lines than ${JSON.stringify(size)}`,
    );
    await rowsAre(19, 'rows that follow the smaller text');

    await openSession(page, ctx.session.name);
    await page.waitForSelector('.pane-active .terminal-content', { timeout: 15000 });
    await sized(12, 'the size to be kept over a reload');
    expect(await settled(chrome, CHROME)).toEqual(before.chrome);

    await clickMenuItem(page, ['View', 'Make Text Bigger']);
    await sized(13, 'the terminal text to grow with the rest');
    expect((await settled(chrome, CHROME)).header).toBeGreaterThan(before.chrome.header);

    await clickMenuItem(page, ['View', 'Make Text Normal Size']);
    await sized(15, 'both back to normal');
    expect(await settled(chrome, CHROME)).toEqual(before.chrome);
    await rowsAre(24, 'rows of 24px again');
    await sizeWhere((now) => isDeepStrictEqual(now, size), `${JSON.stringify(size)} again`);
  });
});
