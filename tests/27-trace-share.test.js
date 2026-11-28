/**
 * Debug > Copy Trace… shows the last actions of the trace, redacted, and
 * copies exactly what it showed. The trace is the suite server's own
 * (`--trace`), made by this test's actions: synthetic, never a user's.
 */

const {
  describeE2E,
  waitForShellPrompt,
  waitForCondition,
  splitPaneKeyboard,
  waitForPaneCount,
  openSession,
} = require('./helpers');
const { clickMenuItem } = require('./helpers/menus');
const { CONFIG_URL, startConfigServer } = require('./helpers/config-server');

describeE2E('Scenario: a redacted trace from the Debug menu', {}, (ctx) => {
  test('the preview shows the redacted trace, and Copy copies exactly that', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    // An action of the user's, for the trace to hold.
    await splitPaneKeyboard(page, 'horizontal');
    await waitForPaneCount(page, 2);

    await clickMenuItem(page, ['Debug', 'Copy Trace…']);
    const preview = page.locator('[data-testid="trace-share-preview"]');
    await preview.waitFor({ state: 'visible', timeout: 15000 });
    const shown = await waitForCondition(
      page,
      async () => {
        const text = await preview.textContent();
        return text && text.includes('"layer"') ? text : null;
      },
      15000,
      'the preview to show trace lines',
    );
    // The session's name is in the server's trace, and not in what is shown.
    expect(shown).not.toContain(ctx.session.name);
    expect(shown).not.toMatch(/\/home\/|\/tmp\//);

    await page.locator('button', { hasText: /^Copy \d+ lines$/ }).click();
    const copied = await waitForCondition(
      page,
      () => page.evaluate(() => window.__tmuxyLastClipboard?.text ?? null),
      10000,
      'the trace to be copied',
    );
    expect(copied).toBe(shown);

    // Escape dismisses it, with the focus wherever the menu left it.
    await clickMenuItem(page, ['Debug', 'Copy Trace…']);
    await preview.waitFor({ state: 'visible', timeout: 15000 });
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden', timeout: 10000 });
  }, 90000);

  test('with traces off, it says how to turn them on, not "An error has occurred"', async () => {
    // A server of its own with fresh state dirs: traces off, as on a first run.
    const stop = await startConfigServer();
    try {
      const { page } = ctx;
      await openSession(page, ctx.session.name, CONFIG_URL);
      await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
      await clickMenuItem(page, ['Debug', 'Copy Trace…']);
      const problem = page.locator('[data-testid="trace-share-problem"]');
      await problem.waitFor({ state: 'visible', timeout: 15000 });
      const box = await problem.boundingBox();
      expect(box && box.width > 0 && box.height > 0).toBe(true);
      expect(await problem.textContent()).toContain('Debug ▸ Enable Traces');
      expect(await page.locator('button', { hasText: /^Copy/ }).isDisabled()).toBe(true);
      await page.keyboard.press('Escape');
      await problem.waitFor({ state: 'hidden', timeout: 10000 });
    } finally {
      await stop();
    }
  }, 90000);
});
