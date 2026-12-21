/**
 * A tab is named for its running program when it is not a shell (`top`, `nvim`,
 * `claude`), and for its pane's directory while at a shell (falling back so
 * `/` or an unreadable cwd never produces ""). The strip hides a tab named "",
 * so a tab running a root process such as `top` on macOS must still stay in the
 * strip, named `top`. A name the user gives it from the shell is the name, a
 * leading dash and all.
 */

const { describeE2E, typeInTerminal, pressEnter, waitForCondition } = require('./helpers');
const { TMUXY_CLI } = require('./helpers/cli');

describeE2E(
  'Scenario: a tab is named for its running program and returns to its folder at a shell',
  {},
  (ctx) => {
    test('a pane running top names its tab top in the strip, and quitting top returns to the directory name', async () => {
      await ctx.setupPage();
      const page = ctx.page;
      const tabs = async () => page.$$eval('.tab-name[data-window-id]', (els) => els.length);
      const visibleTabLabel = () =>
        page.$eval('.tab-name[data-window-id] .tab-name-label', (el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 ? el.textContent.trim() : null;
        });
      const before = await tabs();
      expect(before).toBeGreaterThan(0);

      await typeInTerminal(page, 'top');
      await pressEnter(page);
      await waitForCondition(
        page,
        async () => (await ctx.session.getPaneInfo()).some((p) => p.command === 'top'),
        15000,
        'top to be the pane command',
      );

      // A non-shell program names the tab after itself (never "") and stays visible in the strip.
      await waitForCondition(
        page,
        async () => (await visibleTabLabel()) === 'top',
        15000,
        async () =>
          `the tab label to show "top" (shows ${JSON.stringify(await visibleTabLabel())})`,
      );
      await waitForCondition(
        page,
        async () => (await tabs()) === before,
        10000,
        'the tab to stay in the strip',
      );
      const label = await page.$eval('.tab-name[data-window-id]', (el) =>
        el.getAttribute('aria-label'),
      );
      expect(label).toMatch(/^Tab 1: top\b/);

      // Quitting top returns to the shell, so the tab returns to the directory name.
      await page.keyboard.press('q');
      await waitForCondition(
        page,
        async () => {
          const [pane] = await ctx.session.getPaneInfo();
          if (!pane || pane.command === 'top') return false;
          const cwdName = pane.cwd ? pane.cwd.split('/').pop() || pane.cwd : pane.command;
          return (await visibleTabLabel()) === cwdName;
        },
        15000,
        async () =>
          `the tab label to return to its folder name (shows ${JSON.stringify(await visibleTabLabel())})`,
      );
    }, 90000);
  },
);

describeE2E('Scenario: a tab renamed from its shell', {}, (ctx) => {
  test('`tmuxy tab rename -- -1` names the tab -1 in the strip', async () => {
    await ctx.setupPage();
    const page = ctx.page;

    // The name is rename-window's operand. Without `--` before it, tmux
    // read `-1` as a flag and refused the rename ("unknown flag -1").
    await typeInTerminal(page, `${TMUXY_CLI} tab rename -- -1`);
    await pressEnter(page);
    const shown = () =>
      page.$eval('.tab-name[data-window-id] .tab-name-label', (el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? el.textContent.trim() : null;
      });
    await waitForCondition(
      page,
      async () => (await shown()) === '-1',
      15000,
      async () => {
        return `the tab to show "-1" (shows ${JSON.stringify(await shown())})`;
      },
    );
  }, 60000);

  test('`tmuxy tab create -- -2` opens a tab named -2 in the strip', async () => {
    await ctx.setupPage();
    const page = ctx.page;

    // Without `--` a word that starts with a dash is a bad option; after it
    // the word is the new tab's name.
    await typeInTerminal(page, `${TMUXY_CLI} tab create -- -2`);
    await pressEnter(page);
    const names = () =>
      page.$$eval('.tab-name[data-window-id] .tab-name-label', (els) =>
        els
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          })
          .map((el) => el.textContent.trim()),
      );
    await waitForCondition(
      page,
      async () => (await names()).includes('-2'),
      15000,
      async () => {
        return `a tab named "-2" in the strip (shows ${JSON.stringify(await names())})`;
      },
    );
  }, 60000);
});
