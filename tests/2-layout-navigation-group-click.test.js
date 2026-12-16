/**
 * Layout & Navigation E2E Tests (a click on a pane group's tab)
 */

const {
  describeE2E,
  waitForPaneCount,
  splitPaneKeyboard,
  navigatePaneKeyboard,
  clickPaneGroupAdd,
  waitForGroupTabs,
  waitForCondition,
  waitForSettled,
} = require('./helpers/layout-helpers');

// ==================== Scenario 5c: A click on a group's tab ====================

/** How the group's slot is drawn: its text's opacity, and each tab's colour. */
const readLook = (root) => [
  getComputedStyle(root.querySelector('.pane-content')).opacity,
  ...[...root.querySelectorAll('.pane-tab')].map((tab) => getComputedStyle(tab).color),
];

describeE2E('Scenario 5c: A click on a tab of a pane group', {}, (ctx) => {
  test('the member left keeps its look under the pointer until the next one has faded in, the group with the keyboard or not', async () => {
    const { page } = ctx;
    const active = () => page.evaluate(() => window.app.view().activePaneId);
    await ctx.setupPage();
    await splitPaneKeyboard(page, 'vertical');
    await waitForPaneCount(page, 2);
    const beside = await active();
    await navigatePaneKeyboard(page, 'left');
    await waitForCondition(page, async () => (await active()) !== beside, 8000, 'the left pane');
    await clickPaneGroupAdd(page);
    await waitForGroupTabs(page, 2);
    await waitForSettled(page);

    const slot = page.locator('.pane-layout-item:not([inert])', {
      has: page.locator('.pane-tab:nth-child(2)'),
    });

    /** Click the parked member's tab: what the slot drew just before, and its still copy after. */
    const clickParked = async () => {
      const tab = slot.locator('.pane-tab:not(.pane-tab-selected)');
      const id = await tab.getAttribute('data-pane-tab');
      const title = await tab.locator('.pane-tab-title').boundingBox();
      await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2, { steps: 4 });
      const look = () => slot.evaluate(readLook);
      await waitForCondition(
        page,
        async () => (await look())[0] === '1',
        5000,
        'the pane under the pointer to brighten',
      );
      await waitForCondition(
        page,
        () =>
          page.evaluate(() =>
            document
              .getAnimations()
              .every((a) => a.playState !== 'running' || !(a instanceof CSSTransition)),
          ),
        5000,
        "the hover's transitions to end",
      );
      const before = await look();
      await page.evaluate((source) => {
        const read = new Function(`return (${source})`)();
        window.__copies = [];
        new MutationObserver((changes, observer) => {
          const copy = changes
            .flatMap((c) => [...c.addedNodes])
            .find((n) => n.classList?.contains('pane-group-switch-out'));
          if (!copy) return;
          observer.disconnect();
          const sample = () => {
            if (!copy.isConnected) return void (window.__copiesDone = true);
            window.__copies.push(read(copy));
            requestAnimationFrame(sample);
          };
          window.__copiesDone = false;
          sample();
        }).observe(document.querySelector('.pane-layout'), { childList: true });
      }, readLook.toString());
      await page.mouse.down();
      await page.mouse.up();
      await waitForCondition(
        page,
        () => page.evaluate(() => window.__copiesDone === true),
        10000,
        'the copy to come and go',
      );
      await waitForCondition(page, async () => (await active()) === id, 8000, 'the member clicked');
      return { before, copies: await page.evaluate(() => window.__copies) };
    };

    for (const focused of [true, false]) {
      if (!focused) {
        await page.locator(`.pane-layout-item[data-pane-id="${beside}"] .pane-content`).click();
        await waitForCondition(
          page,
          async () => (await active()) === beside,
          8000,
          'the right pane',
        );
      }
      await waitForSettled(page);
      const { before, copies } = await clickParked();
      expect(copies.length).toBeGreaterThan(0);
      for (const copy of copies) expect(copy).toEqual(before);
    }
  }, 120000);
});
