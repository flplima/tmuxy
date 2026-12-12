/**
 * A float is its tab's overlay: when the tab closes, by its ✕ or by
 * `tmuxy tab kill`, the floats opened over it close with it, and none is
 * left showing over the tab that remains.
 */

const {
  describeE2E,
  runCommand,
  waitForWindowCount,
  typeInTerminal,
  pressEnter,
  TMUXY_CLI,
  createWindowKeyboard,
  waitForCondition,
  openFloatFromCli,
  waitForNoModal,
} = require('./helpers/layout-helpers');
const { tmuxWindow, tmuxWindows } = require('./helpers/tmux-read');

// ====== Scenario 6k: a tab takes the floats opened over it when it closes ======

describeE2E('Scenario 6k: Closing a tab closes its floats', {}, (ctx) => {
  const activeTab = () => ctx.page.evaluate(() => window.app?.view().activeTabId);

  /** Click a tab's button, and resolve once the app is on its window. */
  async function clickTab(windowId) {
    await ctx.page.click(`.tab-name[data-window-id="${windowId}"] .tab-name-label`);
    await waitForCondition(
      ctx.page,
      async () => (await activeTab()) === windowId,
      8000,
      `the click on tab ${windowId} to make it the active one`,
    );
  }

  /** A float over `windowId`, opened from its pane: its pane and window. */
  async function floatOver(windowId) {
    await clickTab(windowId);
    const pane = await openFloatFromCli(ctx);
    const window = tmuxWindow(pane);
    expect(window.type).toBe('float');
    expect(window.parent).toBe(windowId);
    return { pane, window: window.id };
  }

  /** The tab is closed, its float's window gone in tmux, and nothing of the float on screen. */
  async function expectFloatGoneWith(tab, float) {
    const windows = () => tmuxWindows(ctx.session.name).map((w) => w.id);
    await waitForCondition(
      ctx.page,
      async () => !windows().includes(tab) && !windows().includes(float.window),
      15000,
      () => `tab ${tab} and its float's window ${float.window} closed: tmux has ${windows()}`,
    );
    await waitForNoModal(ctx.page);
    await waitForCondition(
      ctx.page,
      () =>
        ctx.page.evaluate(
          (pane) =>
            !document.querySelector(`[data-float-pill="${pane}"]`) &&
            !document.querySelector(`.float-container[data-pane-id="${pane}"]`),
          float.pane,
        ),
      10000,
      `no pill or float left on screen for ${float.pane}`,
    );
  }

  test('a tab closed by its ✕, then one closed by tmuxy tab kill, each takes its float with it', async () => {
    await ctx.setupPage();
    const first = await activeTab();
    await createWindowKeyboard(ctx.page);
    await waitForWindowCount(ctx.page, 2, 10000);
    const second = await activeTab();

    // The ✕ of a tab you are not on: the float over it was off screen, and
    // stays gone rather than coming up over the tab left.
    const overFirst = await floatOver(first);
    await clickTab(second);
    await waitForNoModal(ctx.page);
    await ctx.page.click(`.tab-name[data-window-id="${first}"] .tab-close`);
    await waitForWindowCount(ctx.page, 1, 10000);
    await expectFloatGoneWith(first, overFirst);

    // `tmuxy tab kill` typed in the tab itself, its float minimized to a pill.
    await createWindowKeyboard(ctx.page);
    await waitForWindowCount(ctx.page, 2, 10000);
    const third = await activeTab();
    const overSecond = await floatOver(second);
    await ctx.page.click('.float-container .pane-header-minimize');
    await waitForNoModal(ctx.page);
    await ctx.page.waitForSelector(`[data-float-pill="${overSecond.pane}"]`, { state: 'visible' });
    await typeInTerminal(ctx.page, `${TMUXY_CLI} tab kill`);
    await pressEnter(ctx.page);
    await waitForWindowCount(ctx.page, 1, 15000);
    await expectFloatGoneWith(second, overSecond);
    await waitForCondition(
      ctx.page,
      async () => (await activeTab()) === third,
      8000,
      `tab ${third} to be the active one once ${second} closed`,
    );
    // The tab left takes input.
    const TOKEN = 'LEFT_TAB_' + Date.now();
    await runCommand(ctx.page, `echo ${TOKEN}`, TOKEN);
  }, 120000);
});
