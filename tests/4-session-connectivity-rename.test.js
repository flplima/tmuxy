/**
 * A session renamed from its own shell: the status line's session segment
 * reads the new name as soon as tmux has it, with nothing else done on the
 * page. The rename changed the server's state but no delta carried the name,
 * so the line kept the old one until the next full state (a reload, or more
 * than half the panes changing at once). The session has two tabs, as the one
 * it was found in had: with a single pane, the shell's next prompt alone is
 * such a change, and hid the bug.
 */

const {
  describeE2E,
  typeInTerminal,
  pressEnter,
  waitForCondition,
  waitForShellPrompt,
} = require('./helpers');
const { TMUXY_CLI } = require('./helpers/cli');

/** The session segment's text, when it is drawn inside the status line. */
const shownSession = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector('[data-testid="tmux-status-bar"]');
    const el = bar?.querySelector('.statusline-session');
    if (!bar || !el) return null;
    const box = el.getBoundingClientRect();
    const line = bar.getBoundingClientRect();
    const inside =
      box.width > 0 &&
      box.height > 0 &&
      box.left >= line.left &&
      box.right <= line.right &&
      box.top >= line.top &&
      box.bottom <= line.bottom;
    return inside ? el.textContent.trim() : null;
  });

describeE2E('Scenario: a session renamed from its shell', {}, (ctx) => {
  test('tmuxy session rename in a pane shows the new name on the status line at once', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    const before = ctx.session.name;
    const after = `${before}_renamed`;
    // A second tab, opened from the shell; the rename is typed in its pane.
    const firstTab = await ctx.session.activeTab();
    await typeInTerminal(page, `${TMUXY_CLI} tab create`);
    await pressEnter(page);
    await ctx.session.waitForWindowCount(2);
    await waitForCondition(
      page,
      async () => (await ctx.session.activeTab()) !== firstTab,
      10000,
      'the new tab to be the current one',
    );
    await waitForShellPrompt(page);

    await waitForCondition(
      page,
      async () => (await shownSession(page)) === `[${before}]`,
      15000,
      async () => `the status line to show [${before}] (shows ${await shownSession(page)})`,
    );

    try {
      await typeInTerminal(page, `${TMUXY_CLI} session rename ${after}`);
      await pressEnter(page);
      await waitForCondition(
        page,
        async () => (await shownSession(page)) === `[${after}]`,
        10000,
        async () => `the status line to show [${after}] (shows ${await shownSession(page)})`,
      );
    } finally {
      // Back to the name the teardown kills it by, the way it was renamed.
      await typeInTerminal(page, `${TMUXY_CLI} session rename ${before}`);
      await pressEnter(page);
      await waitForCondition(
        page,
        async () => (await shownSession(page)) === `[${before}]`,
        10000,
        async () => `the status line to show [${before}] again (shows ${await shownSession(page)})`,
      );
    }
  }, 60000);
});
