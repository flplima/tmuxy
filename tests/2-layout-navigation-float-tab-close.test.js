/**
 * A float is its tab's overlay: when the tab closes, by its ✕ or by
 * `tmuxy tab kill`, the floats opened over it close with it, and none is
 * left showing over the tab that remains. And it opens over the tab it was
 * asked for in, whichever session tmux touched last.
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
  waitForFloatModal,
  focusedFloatPaneId,
  waitForKeyboardTarget,
} = require('./helpers/layout-helpers');
const { sendPrefixCommand, openSidebarKeyboard } = require('./helpers/keyboard');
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

// ====== Scenario 6n: the float and sidebar shortcuts stay in the session on screen ======

describeE2E('Scenario 6n: A shortcut acts in its own session', {}, (ctx) => {
  test('with a newer session on the server, prefix p f floats over this tab and nav left reaches this sidebar', async () => {
    await ctx.setupPage();
    const home = await ctx.page.evaluate(() => window.app?.view().activeTabId);
    // tmux answers a command that names no target for the session touched
    // last: a new one here, and for anybody who has grouped panes the hidden
    // one that parks the members.
    const newer = `newer_${Date.now()}`;
    await runCommand(
      ctx.page,
      `${TMUXY_CLI} session new ${newer} && echo MADE_$((40+2))`,
      'MADE_42',
    );
    try {
      await sendPrefixCommand(ctx.page, 'p');
      await ctx.page.keyboard.press('f');
      await waitForFloatModal(ctx.page, 20000);
      await waitForCondition(
        ctx.page,
        async () => (await focusedFloatPaneId(ctx.page)) !== null,
        10000,
        'the float to take the keyboard',
      );
      const float = tmuxWindow(await focusedFloatPaneId(ctx.page));
      expect(float.parent).toBe(home);
      expect(tmuxWindows(newer).map((w) => w.type)).not.toContain('float');
      await ctx.page.click('.float-container .pane-header-close');
      await waitForNoModal(ctx.page);

      await openSidebarKeyboard(ctx.page, 'left');
      await ctx.page.waitForSelector('.sidebar-column-left', { state: 'visible' });
      await typeInTerminal(ctx.page, `${TMUXY_CLI} nav left`);
      await pressEnter(ctx.page);
      await waitForCondition(
        ctx.page,
        () => ctx.page.evaluate(() => window.app?.view().keyboardTarget.kind === 'left'),
        15000,
        'nav left to put the keyboard in the tree',
      );
    } finally {
      ctx.session.runAsOperator(`kill-session -t ${newer}`);
    }
  }, 90000);
});

// ====== Scenario 6o: Escape in a TUI float and promoting a float to a tab ======

describeE2E('Scenario 6o: Float Escape in TUI and Move to New Tab', {}, (ctx) => {
  test('Escape reaches an alternate-screen program in a float, and prefix ! promotes the float into a focused tab', async () => {
    await ctx.setupPage();
    const home = await ctx.page.evaluate(() => window.app?.view().activeTabId);

    const floatPane = await openFloatFromCli(ctx);
    const floatWin = tmuxWindow(floatPane);
    expect(floatWin.type).toBe('float');
    expect(floatWin.parent).toBe(home);

    // Wait for the float shell prompt before typing.
    await waitForCondition(
      ctx.page,
      () =>
        ctx.page.evaluate(() => {
          const text = document.querySelector('.float-container [role="log"]')?.textContent || '';
          return text.length > 3 && /[$#%>❯]/.test(text);
        }),
      15000,
      'float shell prompt',
    );

    // Type directly into the focused float (typeInTerminal clicks the tiled pane behind the modal).
    // Split markers with printf so the wait never matches the echoed command line.
    await waitForKeyboardTarget(ctx.page, 'focused-float');
    await ctx.page.keyboard.type(
      `sh -c 'stty raw -echo; tput smcup; printf "ALT_%s\\r\\n" READY; b=$(dd bs=1 count=1 2>/dev/null | od -An -tx1 | tr -d " \\n"); tput rmcup; stty sane; printf "ESC_%s_%s\\n" "$b" DONE'`,
    );
    await ctx.page.keyboard.press('Enter');
    await waitForCondition(
      ctx.page,
      () =>
        ctx.page.evaluate(() =>
          (document.querySelector('.float-container [role="log"]')?.textContent || '').includes(
            'ALT_READY',
          ),
        ),
      10000,
      'alternate screen ready in float',
    );

    // Press Escape: must reach the alternate-screen program without closing the float.
    await ctx.page.keyboard.press('Escape');
    await waitForCondition(
      ctx.page,
      () =>
        ctx.page.evaluate(() =>
          (document.querySelector('.float-container [role="log"]')?.textContent || '').includes(
            'ESC_1b_DONE',
          ),
        ),
      10000,
      'Escape byte 1b received by alternate-screen program in float',
    );
    await waitForCondition(
      ctx.page,
      () => ctx.page.locator('.float-container').isVisible(),
      5000,
      'float to stay visible after Escape in alternate screen',
    );

    // Promote the single-pane float into a regular tab via prefix !.
    await sendPrefixCommand(ctx.page, '!');
    await waitForNoModal(ctx.page, 10000);
    await waitForCondition(
      ctx.page,
      async () => {
        const active = await ctx.page.evaluate(() => window.app?.view().activeTabId);
        const win = tmuxWindow(floatPane);
        return active === floatWin.id && win.type === 'tab' && win.parent === null;
      },
      10000,
      `float ${floatWin.id} to become the active untagged tab`,
    );

    // Pane is visually rendered as a tiled pane in the new tab and stays focused.
    const box = await ctx.page
      .locator(`.pane-layout-item[data-pane-id="${floatPane}"]`)
      .boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeGreaterThan(100);
    const TOKEN = 'PROMOTED_' + Date.now();
    await runCommand(ctx.page, `echo ${TOKEN}`, TOKEN);
    await waitForCondition(
      ctx.page,
      async () => (await ctx.page.evaluate(() => window.app?.view().activeTabId)) === floatWin.id,
      5000,
      `promoted tab ${floatWin.id} to stay active`,
    );
  }, 90000);
});
