/**
 * Text size E2E Tests
 *
 * The panes' text has a size of its own beside the app's: View > Make Terminal
 * Text Smaller fits more columns into the same window and leaves the tabs,
 * the pane headers, the sidebar and the status line as they were.
 */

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
const COLS = /cols=(\d+)\./;

describeE2E('Scenario 31t: the text size', {}, (ctx) => {
  afterEach(
    () =>
      ctx.page.evaluate(() => {
        localStorage.removeItem('tmuxy-font-size');
        localStorage.removeItem('tmuxy-terminal-font-offset');
      }),
    ctx.hookTimeout,
  );

  test('the terminal text alone gets smaller, with more columns and the same chrome; both move together, and it outlives a reload', async () => {
    const { page } = ctx;
    const sized = (terminal, what) =>
      waitForCondition(
        page,
        async () => (await drawn(page)).terminal === terminal,
        10000,
        async () => `${what}; the page shows ${JSON.stringify(await drawn(page))}`,
      );
    const chrome = async () => (await drawn(page)).chrome;
    /** The columns a program in the pane is told, once they pass `enough`. */
    const colsWhere = async (enough, what) => {
      let cols = 0;
      await waitForCondition(
        page,
        async () => {
          await runCommand(page, 'clear; echo "cols=$(tput cols)."', 'cols=');
          cols = Number((await getTerminalText(page)).match(COLS)?.[1] ?? 0);
          return enough(cols);
        },
        20000,
        () => `${what}; the pane has ${cols}`,
      );
      return cols;
    };

    await ctx.setupPage();
    await page.getByRole('button', { name: 'Toggle tree sidebar' }).click();
    await page.waitForSelector('.sidebar-column-left', { timeout: 10000 });
    await sized(15, 'the default size');
    const before = await drawn(page);
    const cols = await colsWhere((n) => n > 0, 'the pane to have a width');

    for (const size of [14, 13, 12]) {
      await clickMenuItem(page, ['View', 'Make Terminal Text Smaller']);
      await sized(size, `the terminal text to be ${size}px`);
    }
    expect(await settled(chrome, CHROME)).toEqual(before.chrome);
    const wide = await colsWhere((n) => n > cols, `more than ${cols} columns`);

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
    await colsWhere((n) => n === cols, `${cols} columns again, not ${wide}`);
  });
});
