/**
 * Customize from the app (docs/CUSTOMIZATION.md): View > Customize… opens a
 * tab named Customize whose pane is the panel, a pane like any other. Hiding
 * a status item and moving a top-bar item change the chrome; the pane splits
 * with both halves live, closes with its ✕, opens again, and draws again
 * after a reload, where the changes outlive it (the state layer, which `tmuxy
 * ui hide` and `move` write too); Reset All brings the default back. A server
 * with scratch config, data and state dirs of its own is what makes the state
 * file safe to write.
 */

const {
  describeE2E,
  openSession,
  waitForCondition,
  clickMenuItem,
  runCommand,
  splitPaneKeyboard,
  windowCount,
} = require('./helpers');
const { CONFIG_URL, startConfigServer, unsetConfigVariable } = require('./helpers/config-server');
const { waitUntil, settled } = require('./helpers/wait');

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

const PANEL = '[data-testid="customize-panel"]';

/**
 * Where the panel is drawn: its pane, whether its box is inside that pane's,
 * and the active tab's name. Null while no panel is on screen.
 */
const panelSeen = (page) =>
  page.evaluate((sel) => {
    const panel = document.querySelector(sel);
    const pane = panel?.closest('[data-pane-id]');
    const r = panel?.getBoundingClientRect();
    if (!pane || !r || r.width === 0 || r.height === 0) return null;
    const b = pane.getBoundingClientRect();
    const tab = document
      .querySelector('[role="tab"][aria-selected="true"]')
      ?.getAttribute('aria-label');
    return {
      paneId: pane.getAttribute('data-pane-id'),
      inside: r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom,
      width: r.width,
      tab: tab?.replace(/^Tab \d+: /, '').replace(/ \(active\)$/, '') ?? null,
      panels: document.querySelectorAll(sel).length,
    };
  }, PANEL);

/** Wait until the panel is drawn inside its pane, in the active tab named Customize. */
async function waitForPanel(page, why) {
  let seen = null;
  await waitForCondition(
    page,
    async () => (seen = await panelSeen(page))?.inside === true && seen.tab === 'Customize',
    15000,
    () => `${why} (last: ${JSON.stringify(seen)})`,
  );
  return seen;
}

/** Open Customize from the View menu; wait for its tab and the panel in its pane. */
async function openCustomize(page) {
  await clickMenuItem(page, ['View', 'Customize…']);
  return waitForPanel(page, 'the Customize tab to open with the panel in its pane');
}

/** The active tab's label as the strip draws it, or null while it draws none. */
const activeTabLabel = (page) =>
  page.evaluate(() => {
    const label = document.querySelector('.tab-name.tab-name-active .tab-name-label');
    const r = label?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? label.textContent : null;
  });

/** Wait until the active tab's label is not Customize; returns the label. */
async function waitForTabRenamed(page, why) {
  let label = null;
  await waitUntil(async () => (label = await activeTabLabel(page)) && label !== 'Customize', {
    what: why,
    saw: () => label,
  });
  return label;
}

/**
 * What the hover card draws for the widget pane `paneId`: whether the title
 * of its mark sits inside the pane's box in the card, its height, and the
 * mark's text. Null while no card is up or it draws no mark for that pane.
 */
const previewMark = (page, paneId) =>
  page.evaluate((id) => {
    const card = document.querySelector('[data-testid="tab-preview"]');
    const box = card?.querySelector(`.tab-overview-box[data-pane-id="${id}"]`);
    const mark = box?.querySelector('[data-testid="tab-shot-widget"]');
    const title = mark?.querySelector('.tab-shot-widget-title');
    if (!title) return null;
    const r = title.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    return {
      text: mark.textContent,
      inside: r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom,
      height: r.height,
    };
  }, paneId);

/** The panel's row for `id` in `area`, as a locator. */
const panelRow = (page, area, id) =>
  page.locator(`[data-customize-area="${area}"] [data-customize-item="${id}"]`);

/** What the status line draws, area by area, in order: the reading a cancelled drag must leave alone. */
const statusOrder = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-area^="status."][data-item]')).map(
      (el) => `${el.getAttribute('data-area')} ${el.getAttribute('data-item')}`,
    ),
  );

/** The panel's sentence for the drag (its aria-live text). */
const dragSaid = (page) =>
  page.evaluate(
    () => document.querySelector('[data-testid="customize-panel"] .customize-said')?.textContent,
  );

/**
 * Scroll the panel so the rows `selectors` name sit around its middle, away
 * from the edges where a held row scrolls it.
 */
const centreBetween = (page, selectors) =>
  page.evaluate((sels) => {
    const panel = document.querySelector('[data-testid="customize-panel"]');
    const ys = sels.map((sel) => document.querySelector(sel).getBoundingClientRect());
    const mid = (Math.min(...ys.map((r) => r.top)) + Math.max(...ys.map((r) => r.bottom))) / 2;
    const box = panel.getBoundingClientRect();
    panel.scrollTop += mid - (box.top + box.height / 2);
  }, selectors);

/**
 * Press the grip of `id` in `area` and move the mouse, in steps, to the top
 * (`edge: 'top'`) or bottom edge of the row `over` of `overArea`, until the
 * panel says `says`. The mouse is left down.
 */
async function holdOver(page, { area, id, overArea, over, edge, says }) {
  await centreBetween(page, [
    `[data-customize-area="${area}"] [data-customize-item="${id}"]`,
    `[data-customize-area="${overArea}"] [data-customize-item="${over}"]`,
  ]);
  const grip = await panelRow(page, area, id).locator('.customize-grip').boundingBox();
  const target = await panelRow(page, overArea, over).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  const y = edge === 'top' ? target.y + 2 : target.y + target.height - 2;
  await page.mouse.move(target.x + 60, y, { steps: 10 });
  await waitUntil(async () => (await dragSaid(page))?.includes(says), {
    what: `the panel to say "${says}"`,
    saw: () => dragSaid(page),
  });
}

/** Release the held row where it is, then wait for nothing to change in the status line. */
async function letGoAndSettle(page, before, why) {
  await page.mouse.up();
  const after = await settled(() => statusOrder(page), { what: why });
  expect(after).toEqual(before);
}

describeE2E('Scenario 31f: customize the chrome from the app', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('a Customize tab: edit the bars, select it again, split it, close it, open it, reload, reset', async () => {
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

    const tabs = await windowCount(page);
    const first = await openCustomize(page);
    const opened = await settled(() => windowCount(page), {
      what: 'the tabs once Customize opened',
    });
    expect(opened).toBe(tabs + 1);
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

    // From another tab, the action selects the Customize pane there is.
    await page.locator('[role="tab"][aria-label^="Tab 1:"]').click();
    await waitForCondition(
      page,
      async () => (await panelSeen(page)) === null,
      5000,
      'the first tab to be shown',
    );
    const again = await openCustomize(page);
    expect(again.paneId).toBe(first.paneId);
    expect(again.panels).toBe(1);
    const still = await settled(() => windowCount(page), { what: 'the tabs once it was selected' });
    expect(still).toBe(tabs + 1);

    // Split: a shell beside the panel, each half live.
    await splitPaneKeyboard(page, 'vertical');
    await runCommand(page, 'echo beside-customize', 'beside-customize');
    const half = await waitForPanel(page, 'the panel to stay in its narrower pane');
    expect(half.width).toBeLessThan(first.width);
    // A hidden item leaves its list for Add an item; the area's Reset brings it back.
    await page
      .locator('[data-customize-area="status.right"]')
      .getByRole('button', { name: 'Reset status.right' })
      .click();
    await waitForDrawn(page, 'core.status.host', 'status.right', STATUS, 'Reset from the half');

    // The pane's own ✕ closes it; the action then opens a new one.
    await page.click(`[data-pane-id="${first.paneId}"] .pane-header-close`);
    await waitForCondition(
      page,
      async () => (await panelSeen(page)) === null,
      10000,
      'the Customize pane to close',
    );
    const reopened = await openCustomize(page);
    expect(reopened.paneId).not.toBe(first.paneId);
    await panelRow(page, 'status.right', 'core.status.host')
      .getByRole('button', { name: 'Hide Host' })
      .click();
    await waitForGone(page, 'core.status.host', 'the host to leave again');

    await page.reload();
    await waitForPanel(page, 'the Customize pane to draw again after a reload');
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

  test('drag rows by their grip: reorder a bar, move to another bar, refuse, cancel, keep over a reload', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitForDrawn(page, 'core.status.session', 'status.right', STATUS, 'the line to draw');
    await openCustomize(page);
    await holdOver(page, {
      area: 'status.right',
      id: 'core.status.host',
      overArea: 'status.right',
      over: 'core.status.session',
      edge: 'bottom',
      says: 'Drop Host in status.right at place 3.',
    });
    await page.mouse.up();
    const hostAfterSession = async () => {
      const host = await drawnIn(page, 'core.status.host', 'status.right', STATUS);
      const session = await drawnIn(page, 'core.status.session', 'status.right', STATUS);
      return host?.inside && session?.inside && host.left >= session.right;
    };
    await waitUntil(hostAfterSession, { what: 'the host to be drawn after the session' });

    await holdOver(page, {
      area: 'topbar.actions',
      id: 'core.topbar.new-tab',
      overArea: 'topbar.right',
      over: 'core.topbar.right-sidebar-title',
      edge: 'top',
      says: 'Drop New Tab in topbar.right at place 1.',
    });
    await page.mouse.up();
    const newTabFirstRight = async () => {
      const newTab = await drawnIn(page, 'core.topbar.new-tab', 'topbar.right', TOP_BAR);
      const toggle = await drawnIn(page, 'core.topbar.right-sidebar', 'topbar.right', TOP_BAR);
      return newTab?.inside && toggle?.inside && newTab.right <= toggle.left;
    };
    await waitUntil(newTabFirstRight, { what: 'the new-tab button first at the far end' });

    const before = await settled(() => statusOrder(page), {
      what: 'the status line after the drops',
    });
    await holdOver(page, {
      area: 'status.right',
      id: 'core.status.session',
      overArea: 'topbar.left',
      over: 'core.topbar.menu',
      edge: 'bottom',
      says: 'topbar.left does not take Session.',
    });
    await letGoAndSettle(page, before, 'the status line after a drop the top bar refused');

    await holdOver(page, {
      area: 'status.right',
      id: 'core.status.session',
      overArea: 'status.center',
      over: 'core.status.message',
      edge: 'top',
      says: 'Drop Session in status.center at place 1.',
    });
    await page.keyboard.press('Escape');
    await waitUntil(() => page.evaluate(() => !document.querySelector('.customize [data-held]')), {
      what: 'Escape to let go of the row',
    });
    await letGoAndSettle(page, before, 'the status line after Escape');
    const open = await settled(
      () => page.evaluate(() => !!document.querySelector('[data-testid="customize-panel"]')),
      { what: 'the panel after Escape let go of a row' },
    );
    expect(open).toBe(true);

    await page.reload();
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitUntil(hostAfterSession, { what: 'the host to stay after the session over a reload' });
    await waitUntil(newTabFirstRight, { what: 'the new-tab button to stay at the far end' });
  });
  test('the Customize tab is named for its pane while it holds it, and its hover card shows the widget', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    const first = await openCustomize(page);

    // Hovering the tab: the card draws the widget's mark, big enough to read.
    await page.locator('.tab-name.tab-name-active').hover();
    let mark = null;
    await waitUntil(
      async () => (mark = await previewMark(page, first.paneId))?.inside && mark.height > 8,
      { what: 'the hover card to draw the Customize mark', saw: () => mark },
    );
    expect(mark.text).toContain('Customize');
    await page.mouse.move(0, 400);

    // Split, then close the Customize pane: the shell left is not Customize.
    await splitPaneKeyboard(page, 'vertical');
    await runCommand(page, 'echo beside-customize', 'beside-customize');
    expect((await waitForPanel(page, 'the tab to keep its name beside a shell')).tab).toBe(
      'Customize',
    );
    await page.click(`[data-pane-id="${first.paneId}"] .pane-header-close`);
    await waitForCondition(
      page,
      async () => (await panelSeen(page)) === null,
      10000,
      'the Customize pane to close',
    );
    await waitForTabRenamed(page, 'the tab to drop the Customize name once its pane closed');

    // Ctrl+C ends the widget: its pane is a shell again, and so is its tab's name.
    await openCustomize(page);
    await page.keyboard.press('Control+c');
    await waitForCondition(
      page,
      async () => (await panelSeen(page)) === null,
      15000,
      'Ctrl+C to end the widget',
    );
    await waitForTabRenamed(page, 'the tab to drop the Customize name once the widget ended');
  });
});
