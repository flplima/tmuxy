/**
 * The watch page: an Apple Watch opening the app gets `watch.html`, the app
 * itself shrunk to the watch's screen: the tabs, the active tab's panes and
 * the status line. It asks for 80x24, as a phone does, and only looks: no tap or
 * key on it does anything. The viewport is an Apple Watch's (46mm), and what is
 * checked is inside it.
 */

const {
  describeE2E,
  waitForCondition,
  waitUntil,
  settled,
  TMUXY_URL,
  TMUXY_CLI,
} = require('./helpers');

const SCREEN = { width: 208, height: 186 };

/** Whether every element `selector` finds, `count` of them, is whole on the watch's screen. */
const onScreen = (watch, selector, count) =>
  watch.evaluate(
    ([sel, n]) => {
      const found = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null);
      return (
        found.length === n &&
        found.every((e) => {
          const r = e.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.height > 0 &&
            r.left >= -1 &&
            r.top >= -1 &&
            r.right <= window.innerWidth + 1 &&
            r.bottom <= window.innerHeight + 1
          );
        })
      );
    },
    [selector, count],
  );

const PANES = '.pane-layout-item[data-pane-id]';
const paneText = (watch) =>
  watch.evaluate(() =>
    [...document.querySelectorAll('.pane-layout-item [role="log"]')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => e.innerText)
      .join('\n'),
  );

/** Type a line into the app's focused pane. */
async function typeLine(page, text) {
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

const activeTab = (page) => page.evaluate(() => window.app.view().activeTabId);

describeE2E('Scenario: the watch page', {}, (ctx) => {
  test('a watch is sent to the app in small at 80x24, follows it, takes no tap or key, and hands the size back', async () => {
    await ctx.setupTwoPanes('vertical');
    const { page } = ctx;
    await typeLine(page, 'echo seen-$((6*7))');
    const tabSize = async () => {
      const { width, height } = (await ctx.session.getWindowInfo()).find((w) => w.active);
      return { cols: width, rows: height };
    };
    const before = await settled(tabSize, { what: 'the size of the tab' });

    const context = await ctx.browser.newContext({
      viewport: SCREEN,
      hasTouch: true,
      isMobile: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1',
    });
    try {
      const watch = await context.newPage();
      // What tells a watch from the iPhone it says it is.
      await watch.addInitScript(() => delete window.WebSocket);
      await watch.goto(`${TMUXY_URL}/?session=${encodeURIComponent(ctx.session.name)}`);
      await watch.waitForURL(/\/watch\.html\?session=/);

      // The tab, both panes and the status line, whole on the screen at once.
      const wholeApp = async (tabs, panes) =>
        (await onScreen(watch, '.tab-name[data-window-id]', tabs)) &&
        (await onScreen(watch, PANES, panes)) &&
        (await onScreen(watch, '.tmux-status-bar', 1));
      await waitForCondition(watch, () => wholeApp(1, 2), 15000, 'the app on the watch');
      await waitForCondition(
        watch,
        async () => (await paneText(watch)).includes('seen-42'),
        10000,
        'the text of the pane',
      );
      const small = await settled(tabSize, { what: 'the size of the tab with the watch' });
      expect(small).toEqual({ cols: 80, rows: 24 });
      expect(before.cols).toBeGreaterThan(small.cols);

      // A new tab on the desktop is the one the watch shows.
      await typeLine(page, `${TMUXY_CLI} tab create watch-two`);
      await waitForCondition(watch, () => wholeApp(2, 1), 10000, 'the new tab on the watch');
      const shown = await settled(() => activeTab(page), { what: 'the tab the app shows' });

      // A tap on the other tab and keys typed at the watch go nowhere.
      const first = await watch.locator('.tab-name[data-window-id]').first().boundingBox();
      await watch.touchscreen.tap(first.x + first.width / 2, first.y + first.height / 2);
      await watch.keyboard.type('echo typed-on-the-watch');
      await watch.keyboard.press('Enter');
      await expect(settled(() => activeTab(page), { stableFor: 1000 })).resolves.toBe(shown);
      await expect(settled(() => activeTab(watch))).resolves.toBe(shown);
      await expect(settled(() => paneText(watch))).resolves.not.toContain('typed-on-the-watch');
    } finally {
      await context.close();
    }
    await waitUntil(async () => (await tabSize()).cols === before.cols, {
      what: 'the size handed back once the watch is gone',
    });
  });
});
