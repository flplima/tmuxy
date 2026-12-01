/**
 * The top bar, the tabs and the pane headers as areas (docs/CUSTOMIZATION.md):
 * a `ui.toml` in the config dir hides the link's latency badge, adds a top
 * bar button that opens the tabs overview, a tab marker shown only while the
 * tab is zoomed, and the pane's path in its header. Each one is drawn inside
 * its bar, and the terminal grid keeps its size. A server with scratch
 * config, data and state dirs of its own is what makes the files safe to
 * write.
 */

const fs = require('fs');
const path = require('path');
const {
  describeE2E,
  openSession,
  waitForCondition,
  sendPrefixCommand,
  splitPaneKeyboard,
  waitForLayoutSettled,
} = require('./helpers');
const {
  CONFIG_URL,
  CONFIG_DIR,
  startConfigServer,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { tmuxExec } = require('./helpers/tmux-socket');
const { settled } = require('./helpers/wait');

const UI_TOML = `
[areas."topbar.actions"]
hide = ["core.topbar.latency"]

[areas."topbar.left"]
add = [{ id = "user.overview", after = "core.topbar.left-sidebar" }]

[areas."tab.right"]
add = ["user.zoomed"]

[areas."pane-header.right"]
add = [{ id = "user.where", first = true }]

[items."user.overview"]
kind = "action"
title = "All Tabs"
action = "core.overview.toggle"

[items."user.zoomed"]
kind = "text"
text = "Z:#{window_zoomed_flag}"
when = "tab.zoomed"

[items."user.where"]
kind = "text"
text = "at:#{pane_current_path}"
`;

/**
 * Item `id` as drawn: its text, and whether its box is inside the element
 * `container` names (the nearest one around it) and one row of it high.
 */
const itemIn = (page, id, container, within = '') =>
  page.evaluate(
    ([itemId, sel, root]) => {
      const el = document.querySelector(`${root} [data-item="${itemId}"]`);
      const box = el?.closest(sel);
      if (!el || !box) return null;
      const b = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const inside =
        r.width > 0 &&
        r.height > 0 &&
        r.left >= b.left - 0.5 &&
        r.right <= b.right + 0.5 &&
        r.top >= b.top - 0.5 &&
        r.bottom <= b.bottom + 0.5;
      return { text: el.textContent, inside, boxHeight: b.height };
    },
    [id, container, within],
  );

async function waitForItem(page, id, container, text, within = '') {
  let seen = null;
  await waitForCondition(
    page,
    async () => {
      seen = await itemIn(page, id, container, within);
      return seen !== null && seen.inside && seen.text === text;
    },
    20000,
    `${id} to show "${text}" inside ${container} (last: ${JSON.stringify(seen)})`,
  );
  return seen;
}

/** The grid as the user sees it, and the active pane's header height. */
const gridBox = (page) =>
  page.evaluate(() => {
    const grid = document.querySelector('.pane-layout')?.getBoundingClientRect();
    const header = document
      .querySelector('.pane-layout-item.pane-active .pane-header')
      ?.getBoundingClientRect();
    return {
      width: Math.round(grid?.width ?? 0),
      height: Math.round(grid?.height ?? 0),
      header: Math.round(header?.height ?? 0),
    };
  });

describeE2E('Scenario 31d: the top bar, tabs and pane headers from ui.toml', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('ui.toml hides the latency badge, adds an overview button, a zoom marker and the pane path', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    const session = ctx.session.name;
    await openSession(page, session, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });

    await splitPaneKeyboard(page);
    await sendPrefixCommand(page, 'z');
    await waitForCondition(
      page,
      async () =>
        tmuxExec(`display-message -t ${session} -p "#{window_zoomed_flag}"`).trim() === '1',
      8000,
      'tmux to report the window zoomed',
    );
    await waitForLayoutSettled(page);
    await waitForCondition(
      page,
      async () => (await page.$('[data-item="core.topbar.latency"]')) !== null,
      10000,
      'the latency badge to be placed in the top bar by default',
    );

    const windowSize = () =>
      tmuxExec(`display-message -t ${session} -p "#{window_width}x#{window_height}"`).trim();
    const sizeBefore = windowSize();
    const gridBefore = await gridBox(page);

    fs.writeFileSync(path.join(CONFIG_DIR, 'ui.toml'), UI_TOML);

    await waitForCondition(
      page,
      async () => (await page.$('[data-item="core.topbar.latency"]')) === null,
      15000,
      'the latency badge to leave the top bar',
    );
    const button = await waitForItem(page, 'user.overview', '.statusbar-cluster-left', 'All Tabs');
    expect(button.inside).toBe(true);
    const marker = await waitForItem(page, 'user.zoomed', '[role="tab"]', 'Z:1');
    expect(marker.inside).toBe(true);
    // Only the zoomed tab carries it.
    const markers = await settled(
      () => page.$$eval('[data-item="user.zoomed"]', (els) => els.length),
      { what: 'the count of zoom markers' },
    );
    expect(markers).toBe(1);

    const where = tmuxExec(`display-message -t ${session} -p "#{pane_current_path}"`).trim();
    // The zoomed pane's own header: the other pane's is drawn too, out of view.
    const header = await waitForItem(
      page,
      'user.where',
      '.pane-header',
      `at:${where}`,
      '.pane-layout-item.pane-active',
    );
    expect(header.inside).toBe(true);

    // The bars kept their rows: the grid and the header are the size they were.
    const gridAfter = await gridBox(page);
    expect(gridAfter).toEqual(gridBefore);
    expect(header.boxHeight).toBeCloseTo(gridBefore.header, 0);
    expect(windowSize()).toBe(sizeBefore);

    await page.click('[data-item="user.overview"]');
    await waitForCondition(
      page,
      async () =>
        page.evaluate(() => {
          const r = document.querySelector('[data-testid="tab-overview"]')?.getBoundingClientRect();
          return r !== undefined && r.width > 0 && r.height > 0;
        }),
      10000,
      'the tabs overview to open from the top bar button',
    );
    await page.keyboard.press('Escape');
    await waitForCondition(
      page,
      async () => (await page.$('[data-testid="tab-overview"]')) === null,
      10000,
      'the tabs overview to close',
    );
  });
});
