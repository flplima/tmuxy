/**
 * The watch page: an Apple Watch opening the app gets `watch.html`, a map of
 * the active tab's panes with what each is doing. A tap opens a pane's text.
 * It only looks: the session keeps its size, and a tab picked on the watch
 * moves nobody else. The viewport is an Apple Watch's (46mm), and what is
 * checked is inside it.
 */

const { describeE2E, waitForCondition, settled, TMUXY_URL, TMUXY_CLI } = require('./helpers');

const SCREEN = { width: 208, height: 186 };
const boxes = (page) => page.locator('.watch-box');

/** Whether all of an element is inside the watch's screen. */
async function onScreen(locator) {
  const box = await locator.boundingBox();
  return (
    box !== null &&
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= SCREEN.width + 1 &&
    box.y + box.height <= SCREEN.height + 1
  );
}

/** Type a line into the app's focused pane. */
async function typeLine(page, text) {
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

const activeTab = (page) => page.evaluate(() => window.app.view().activeTabId);

describeE2E('Scenario: the watch page', {}, (ctx) => {
  test('a watch is sent to a map of the panes, reads one, picks a tab, and leaves the session as it was', async () => {
    await ctx.setupTwoPanes('vertical');
    const { page } = ctx;
    await typeLine(page, `clear; ${TMUXY_CLI} pane state needs-input; echo asks-$((6*7))`);
    const paneSizes = async () =>
      (await ctx.session.getPaneInfo()).map(({ id, width, height }) => ({ id, width, height }));
    const sizes = await settled(paneSizes, { what: 'the sizes of the two panes' });

    const context = await ctx.browser.newContext({
      viewport: SCREEN,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1',
    });
    try {
      const watch = await context.newPage();
      // What tells a watch from the iPhone it says it is.
      await watch.addInitScript(() => delete window.WebSocket);
      await watch.goto(`${TMUXY_URL}/?session=${encodeURIComponent(ctx.session.name)}`);
      await watch.waitForURL(/\/watch\.html\?session=/);

      // Both panes, side by side and whole on the screen, one of them asking.
      await waitForCondition(
        watch,
        async () =>
          (await boxes(watch).count()) === 2 &&
          (await onScreen(boxes(watch).first())) &&
          (await onScreen(boxes(watch).last())),
        10000,
        'the two panes on the watch',
      );
      const [left, right] = [
        await boxes(watch).first().boundingBox(),
        await boxes(watch).last().boundingBox(),
      ];
      expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1);
      const asking = watch.locator('.watch-box[data-state="needs-input"]');
      await asking.waitFor();

      // The session is not cut to the watch's screen.
      await expect(settled(paneSizes)).resolves.toEqual(sizes);

      // A tap opens its text at the last line, with the way back under it.
      await asking.tap();
      const text = watch.locator('.watch-text');
      await waitForCondition(
        watch,
        async () => (await text.innerText()).includes('asks-42'),
        10000,
        'the text of the tapped pane',
      );
      const back = watch.locator('.watch-back');
      await waitForCondition(watch, () => onScreen(back), 10000, 'the way back on the screen');
      await back.tap();
      await waitForCondition(watch, () => onScreen(asking), 10000, 'the map back on the screen');

      // A new tab takes the app and the watch with it; the watch goes back alone.
      await typeLine(page, `${TMUXY_CLI} tab create watch-two`);
      const shown = watch.locator('.watch-tab.shown');
      await shown.filter({ hasText: 'watch-two' }).waitFor();
      const appTab = await settled(() => activeTab(page), { what: 'the tab the app shows' });
      await watch.locator('.watch-tab').first().tap();
      await asking.waitFor();
      await expect(shown.innerText()).resolves.not.toContain('watch-two');
      await expect(settled(() => activeTab(page))).resolves.toBe(appTab);
    } finally {
      await context.close();
    }
  });
});
