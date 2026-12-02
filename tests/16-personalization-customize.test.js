/**
 * Customize from the app (docs/CUSTOMIZATION.md): View > Customize… opens
 * the panel; hiding a status item and moving a top-bar item change the
 * chrome, the change outlives a reload (it is the state layer, which `tmuxy
 * ui hide` and `move` write too), and Reset All brings the default back. A
 * server with scratch config, data and state dirs of its own is what makes
 * the state file safe to write.
 */

const { describeE2E, openSession, waitForCondition, clickMenuItem } = require('./helpers');
const { CONFIG_URL, startConfigServer, unsetConfigVariable } = require('./helpers/config-server');

/**
 * Where the chrome draws item `id` in `area`: the box of what it draws (a
 * built-in's attributes sit on a wrapper that draws no box, so its
 * children's), and whether that box is inside `bar`. Null when not drawn.
 */
const drawnIn = (page, id, area, bar) =>
  page.evaluate(
    ({ itemId, areaId, barSelector }) => {
      const el = document.querySelector(`[data-item="${itemId}"][data-area="${areaId}"]`);
      const container = document.querySelector(barSelector);
      if (!el || !container) return null;
      const boxes = [el, ...el.children]
        .map((node) => node.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      if (boxes.length === 0) return null;
      const left = Math.min(...boxes.map((r) => r.left));
      const right = Math.max(...boxes.map((r) => r.right));
      const top = Math.min(...boxes.map((r) => r.top));
      const bottom = Math.max(...boxes.map((r) => r.bottom));
      const b = container.getBoundingClientRect();
      const inside = left >= b.left && right <= b.right && top >= b.top && bottom <= b.bottom;
      return { left, right, inside };
    },
    { itemId: id, areaId: area, barSelector: bar },
  );

const STATUS = '[data-testid="tmux-status-bar"]';
const TOP_BAR = '.statusbar';

async function waitForDrawn(page, id, area, bar, why) {
  let seen = null;
  await waitForCondition(
    page,
    async () => (seen = await drawnIn(page, id, area, bar))?.inside === true,
    15000,
    why,
  );
  return seen;
}

async function waitForGone(page, id, why) {
  await waitForCondition(
    page,
    () => page.evaluate((itemId) => !document.querySelector(`[data-item="${itemId}"]`), id),
    15000,
    why,
  );
}

/** Open Customize from the View menu; wait for the panel to be on screen. */
async function openCustomize(page) {
  await clickMenuItem(page, ['View', 'Customize…']);
  await waitForCondition(
    page,
    () =>
      page.evaluate(() => {
        const panel = document.querySelector('[data-testid="customize-panel"] .customize-panel');
        const r = panel?.getBoundingClientRect();
        return !!r && r.width > 0 && r.height > 0;
      }),
    5000,
    'the Customize panel to open',
  );
}

/** The panel's row for `id` in `area`, as a locator. */
const panelRow = (page, area, id) =>
  page.locator(`[data-customize-area="${area}"] [data-customize-item="${id}"]`);

describeE2E('Scenario 31f: customize the chrome from the app', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('hide a status item and move a top-bar item, keep them over a reload, reset', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitForDrawn(page, 'core.status.host', 'status.right', STATUS, 'the host by default');
    const before = await waitForDrawn(
      page,
      'core.topbar.new-tab',
      'topbar.actions',
      TOP_BAR,
      'the new-tab button right after the tabs by default',
    );

    await openCustomize(page);
    await panelRow(page, 'status.right', 'core.status.host')
      .getByRole('button', { name: 'Hide Host' })
      .click();
    await waitForGone(page, 'core.status.host', 'the host to leave the status line');
    await panelRow(page, 'topbar.actions', 'core.topbar.new-tab')
      .getByRole('combobox')
      .selectOption('topbar.right');
    const moved = await waitForDrawn(
      page,
      'core.topbar.new-tab',
      'topbar.right',
      TOP_BAR,
      'the new-tab button to move to the far end of the top bar',
    );
    expect(moved.left).toBeGreaterThan(before.right);
    await page.getByRole('button', { name: 'Close Customize' }).click();
    await waitForCondition(
      page,
      async () => (await page.$('[data-testid="customize-panel"]')) === null,
      5000,
      'the panel to close',
    );

    await page.reload();
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitForDrawn(
      page,
      'core.topbar.new-tab',
      'topbar.right',
      TOP_BAR,
      'the moved button to stay after a reload',
    );
    await waitForDrawn(page, 'core.status.session', 'status.right', STATUS, 'the line to draw');
    await waitForGone(page, 'core.status.host', 'the host to stay hidden after a reload');

    await openCustomize(page);
    await page.getByRole('button', { name: 'Reset every area' }).click();
    await waitForDrawn(page, 'core.status.host', 'status.right', STATUS, 'the host to come back');
    await waitForDrawn(
      page,
      'core.topbar.new-tab',
      'topbar.actions',
      TOP_BAR,
      'the new-tab button to go back after the tabs',
    );
  });
});
