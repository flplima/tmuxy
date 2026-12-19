/**
 * Transient-Frame Layout E2E Tests
 *
 * Samples every animation frame across high-risk layout transitions so a
 * single-frame flash (bare window, empty pane, unexpected dim, collapsed box
 * or phantom chrome tab) fails the test even when the end state looks right.
 */

const {
  describeE2E,
  runCommand,
  waitForShellPrompt,
  waitForTerminalText,
  waitForPaneCount,
  waitForWindowCount,
  waitForCondition,
  waitForSettled,
  waitForLayoutSettled,
  splitPaneKeyboard,
  sendPrefixCommand,
  createWindowKeyboard,
  clickPaneGroupAdd,
  clickGroupTab,
  waitForGroupTabs,
  getGroupTabInfo,
  openFloatFromCli,
  waitForNoModal,
  watchTransientFrames,
} = require('./helpers/layout-helpers');

const activePaneId = (page) => page.evaluate(() => window.app?.view().activePaneId ?? null);
const activeTabId = (page) => page.evaluate(() => window.app?.view().activeTabId ?? null);

/** Wait until no element in the page still carries `selector` (e.g. an animation class). */
function waitForNoElement(page, selector, label) {
  return waitForCondition(
    page,
    () => page.evaluate((sel) => !document.querySelector(sel), selector),
    8000,
    label,
  );
}

/** Run `act` while sampling every painted frame, and assert zero anomalies. */
async function expectCleanTransition(page, label, rules, act) {
  const watcher = await watchTransientFrames(page, rules);
  await act();
  const { frames, anomalies } = await watcher.stop();
  expect(frames).toBeGreaterThanOrEqual(2);
  if (anomalies.length > 0) {
    throw new Error(
      `${label}: ${anomalies.length} transient anomaly(ies) in ${frames} frames:\n` +
        JSON.stringify(anomalies.slice(0, 5), null, 2),
    );
  }
}

describeE2E('Scenario 5t: Transient-frame checks across layout transitions', {}, (ctx) => {
  test('pane group switch shows no bare window, empty pane, dim or phantom tab', async () => {
    const { page } = ctx;
    await ctx.setupPage();

    await runCommand(page, 'echo GROUP_A_MARKER', 'GROUP_A_MARKER');
    const paneA = await activePaneId(page);
    expect(paneA).toMatch(/^%\d+$/);

    await clickPaneGroupAdd(page);
    await waitForGroupTabs(page, 2);
    await waitForCondition(
      page,
      async () => {
        const id = await activePaneId(page);
        return id !== null && id !== paneA;
      },
      10000,
      'the new group member to become active',
    );
    await waitForShellPrompt(page);
    await runCommand(page, 'echo GROUP_B_MARKER', 'GROUP_B_MARKER');
    await waitForNoElement(page, '.pane-group-switch-in', 'group switch fade to finish');
    await waitForSettled(page);

    const rules = { expectNonEmpty: true, forbidDim: true, maxTabs: 1 };

    let tabs = await getGroupTabInfo(page);
    const toA = tabs.findIndex((t) => !t.active);
    await expectCleanTransition(page, 'group switch B -> A', rules, async () => {
      await clickGroupTab(page, toA);
      await waitForTerminalText(page, 'GROUP_A_MARKER', 10000, { notOnLineWith: 'echo' });
      await waitForNoElement(page, '.pane-group-switch-in', 'B -> A fade to finish');
      await waitForSettled(page);
    });

    tabs = await getGroupTabInfo(page);
    const toB = tabs.findIndex((t) => !t.active);
    await expectCleanTransition(page, 'group switch A -> B', rules, async () => {
      await clickGroupTab(page, toB);
      await waitForTerminalText(page, 'GROUP_B_MARKER', 10000, { notOnLineWith: 'echo' });
      await waitForNoElement(page, '.pane-group-switch-in', 'A -> B fade to finish');
      await waitForSettled(page);
    });
  }, 180000);

  test('pane split and close show no bare window, collapsed pane or phantom tab', async () => {
    const { page } = ctx;
    await ctx.setupPage();

    await runCommand(page, 'echo SPLIT_BASE_MARKER', 'SPLIT_BASE_MARKER');
    await waitForLayoutSettled(page);

    await expectCleanTransition(page, 'pane split', { maxTabs: 1 }, async () => {
      await splitPaneKeyboard(page, 'vertical');
      await waitForPaneCount(page, 2);
      await waitForNoElement(page, '.pane-entering', 'split enter transition to finish');
      await waitForLayoutSettled(page);
    });

    const splitPaneId = await activePaneId(page);
    expect(splitPaneId).toMatch(/^%\d+$/);

    await expectCleanTransition(page, 'pane close', { maxTabs: 1 }, async () => {
      await page.click(`.pane-layout-item[data-pane-id="${splitPaneId}"] .pane-header-close`);
      await waitForPaneCount(page, 1);
      await waitForNoElement(page, '.pane-leaving', 'closed pane fold to finish');
      await waitForLayoutSettled(page);
    });

    await waitForTerminalText(page, 'SPLIT_BASE_MARKER', 10000, { notOnLineWith: 'echo' });
  }, 180000);

  test('pane zoom and unzoom show no bare window, empty pane, collapsed box or dim', async () => {
    const { page } = ctx;
    await ctx.setupPage();

    await runCommand(page, 'echo ZOOM_LEFT_MARKER', 'ZOOM_LEFT_MARKER');
    await splitPaneKeyboard(page, 'vertical');
    await waitForPaneCount(page, 2);
    await runCommand(page, 'echo ZOOM_RIGHT_MARKER', 'ZOOM_RIGHT_MARKER');
    await waitForNoElement(page, '.pane-entering', 'split enter transition to finish');
    await waitForLayoutSettled(page);

    const rules = { expectNonEmpty: true, forbidDim: true, maxTabs: 1 };

    await expectCleanTransition(page, 'pane zoom', rules, async () => {
      await sendPrefixCommand(page, 'z');
      await waitForCondition(
        page,
        () => page.evaluate(() => !!document.querySelector('.pane-layout-item.pane-zoomed')),
        8000,
        'active pane to zoom',
      );
      await waitForLayoutSettled(page);
    });

    await expectCleanTransition(page, 'pane unzoom', rules, async () => {
      await sendPrefixCommand(page, 'z');
      await waitForCondition(
        page,
        () =>
          page.evaluate(
            () =>
              !document.querySelector('.pane-layout-item.pane-zoomed') &&
              document.querySelectorAll(
                '.pane-layout-item:not(.pane-window-hidden):not(.pane-zoom-collapsing)',
              ).length === 2,
          ),
        8000,
        'both panes to be visible after unzoom',
      );
      await waitForLayoutSettled(page);
    });
  }, 180000);

  test('float open and close show no bare window or phantom tab', async () => {
    const { page } = ctx;
    await ctx.setupPage();

    await runCommand(page, 'echo FLOAT_BG_MARKER', 'FLOAT_BG_MARKER');
    await waitForLayoutSettled(page);

    await expectCleanTransition(page, 'float open', { maxTabs: 1 }, async () => {
      await openFloatFromCli(ctx);
      await waitForSettled(page);
    });

    await expectCleanTransition(page, 'float close', { maxTabs: 1 }, async () => {
      await page.keyboard.press('Escape');
      await waitForNoModal(page);
      await waitForSettled(page);
    });

    await waitForTerminalText(page, 'FLOAT_BG_MARKER', 10000, { notOnLineWith: 'echo' });
  }, 180000);

  test('tab create, switch and close show no bare window or empty active pane', async () => {
    const { page } = ctx;
    await ctx.setupPage();

    await runCommand(page, 'echo TAB_ONE_MARKER', 'TAB_ONE_MARKER');
    const tab1Id = await activeTabId(page);
    expect(tab1Id).toMatch(/^@\d+$/);
    await waitForLayoutSettled(page);

    await expectCleanTransition(page, 'tab create', { maxTabs: 2 }, async () => {
      await createWindowKeyboard(page);
      await waitForWindowCount(page, 2);
      await waitForLayoutSettled(page);
    });

    await waitForShellPrompt(page);
    await runCommand(page, 'echo TAB_TWO_MARKER', 'TAB_TWO_MARKER');
    const tab2Id = await activeTabId(page);
    expect(tab2Id).toMatch(/^@\d+$/);
    expect(tab2Id).not.toBe(tab1Id);
    await waitForLayoutSettled(page);

    await expectCleanTransition(
      page,
      'tab switch 2 -> 1',
      { expectNonEmpty: true, maxTabs: 2 },
      async () => {
        await page.click(`.tab-list .tab-name[data-window-id="${tab1Id}"]`);
        await waitForCondition(
          page,
          async () => (await activeTabId(page)) === tab1Id,
          10000,
          'tab 1 to become active',
        );
        await waitForTerminalText(page, 'TAB_ONE_MARKER', 10000, { notOnLineWith: 'echo' });
        await waitForLayoutSettled(page);
      },
    );

    await expectCleanTransition(
      page,
      'tab close 2',
      { expectNonEmpty: true, maxTabs: 2 },
      async () => {
        await page.click(`.tab-list .tab-name[data-window-id="${tab2Id}"] .tab-close`);
        await waitForWindowCount(page, 1);
        await waitForLayoutSettled(page);
      },
    );

    await waitForTerminalText(page, 'TAB_ONE_MARKER', 10000, { notOnLineWith: 'echo' });
  }, 180000);
});
