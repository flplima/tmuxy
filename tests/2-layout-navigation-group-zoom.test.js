/**
 * Layout & Navigation E2E Tests (a zoomed pane group)
 */

const {
  describeE2E,
  focusPage,
  typeInTerminal,
  pressEnter,
  waitForTerminalText,
  waitForPaneCount,
  splitPaneKeyboard,
  navigatePaneKeyboard,
  sendPrefixCommand,
  clickPaneGroupAdd,
  clickGroupTab,
  clickGroupTabClose,
  waitForGroupTabs,
  waitForCondition,
  waitForLayoutSettled,
} = require('./helpers/layout-helpers');
const { tmuxPane, tmuxWindow } = require('./helpers/tmux-read');

// ==================== Scenario 5z: A zoomed pane group ====================

describeE2E('Scenario 5z: A zoomed pane group', {}, (ctx) => {
  /** What the user sees of the group, and what tmux has. */
  const seen = () =>
    ctx.page.evaluate(() => {
      const v = window.app.view();
      // The group's own row of tabs: the pane beside it keeps a header too.
      const rows = [...document.querySelectorAll('.pane-tabs')].map((r) => [
        ...r.querySelectorAll('[data-pane-tab]'),
      ]);
      const tabs = rows.reduce((a, b) => (b.length > a.length ? b : a), []);
      const shown =
        tabs.find((t) => t.classList.contains('pane-tab-selected'))?.dataset.paneTab ?? null;
      const el = shown && document.querySelector(`[data-pane-id="${shown}"]`);
      const box = el?.getBoundingClientRect();
      return {
        active: v.activePaneId,
        members: tabs.map((t) => t.dataset.paneTab),
        shown,
        width: box ? Math.round(box.width) : 0,
      };
    });

  const until = (label, check) =>
    waitForCondition(
      ctx.page,
      async () => check(await seen()),
      10000,
      async () => `${label}\nlast seen: ${JSON.stringify(await seen())}`,
    );

  test('a zoomed group keeps its tabs, and a tab click, ctrl+l, an added and a closed member all stay zoomed on the member shown', async () => {
    await ctx.setupPage();

    // Two panes side by side; the left one becomes a group of three.
    await splitPaneKeyboard(ctx.page, 'vertical');
    await waitForPaneCount(ctx.page, 2);
    await navigatePaneKeyboard(ctx.page, 'left');
    await clickPaneGroupAdd(ctx.page);
    await waitForGroupTabs(ctx.page, 2);
    await clickPaneGroupAdd(ctx.page);
    await waitForGroupTabs(ctx.page, 3);
    await waitForLayoutSettled(ctx.page);
    const half = (await seen()).width;
    const windowId = tmuxPane((await seen()).active).windowId;

    await sendPrefixCommand(ctx.page, 'z');
    await waitForCondition(ctx.page, async () => tmuxWindow(windowId).zoomed, 8000, 'the zoom');
    await waitForLayoutSettled(ctx.page);
    // Zoomed, the group keeps its three tabs, and its member fills the tab.
    await until(
      'the zoomed member to fill the tab',
      (s) => s.members.length === 3 && s.width > half * 1.8,
    );

    /** After each step: tmux still zoomed, on the member shown, at the window's width. */
    const stillZoomed = async (label, check) => {
      await until(label, check);
      await waitForLayoutSettled(ctx.page);
      const s = await seen();
      expect(tmuxWindow(windowId).zoomed).toBe(true);
      expect(s.active).toBe(s.shown);
      expect(tmuxPane(s.shown).width).toBe(tmuxWindow(windowId).width);
      expect(s.width).toBeGreaterThan(half * 1.8);
      return s;
    };

    // A tab click shows that member, zoomed. A line of 110 characters fits one
    // row at the window's width, and would wrap at the slot's.
    const [first, second] = (await seen()).members;
    await clickGroupTab(ctx.page, 0);
    await stillZoomed('the clicked member shown', (s) => s.shown === first);
    const line = Array.from({ length: 40 }, (_, i) => i + 1).join(' ');
    await focusPage(ctx.page);
    await typeInTerminal(ctx.page, `echo '${line}'`);
    await pressEnter(ctx.page);
    await waitForTerminalText(ctx.page, line, 15000, { notOnLineWith: 'echo' });

    // ctrl+l steps to the next member, zoomed.
    await navigatePaneKeyboard(ctx.page, 'right');
    await stillZoomed('ctrl+l to show the next member', (s) => s.shown === second);

    // Adding a member shows it, zoomed.
    await clickPaneGroupAdd(ctx.page);
    await waitForGroupTabs(ctx.page, 4);
    await stillZoomed(
      'the added member shown',
      (s) => s.members.length === 4 && ![first, second].includes(s.shown),
    );

    // Closing the member shown hands the slot to the next one, zoomed.
    const index = (await seen()).members.indexOf((await seen()).shown);
    await clickGroupTabClose(ctx.page, index);
    await waitForGroupTabs(ctx.page, 3);
    await stillZoomed('the next member shown after the close', (s) => s.members.length === 3);

    // Unzooming brings the pane on the right back.
    await sendPrefixCommand(ctx.page, 'z');
    await waitForCondition(ctx.page, async () => !tmuxWindow(windowId).zoomed, 8000, 'the unzoom');
  }, 180000);
});
