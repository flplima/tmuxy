/**
 * A plugin in the layout (docs/PLUGINS-UI.md): the fixture plugin
 * `tests/fixtures/plugins/e2e-look`, linked with `tmuxy plugin install
 * --path`, puts an `exec` item in the status line (run in the plugin's
 * directory, with its environment) and an entry at the top of the app menu.
 * `tmuxy preset apply` moves the item to the other end of the line, and
 * removing the plugin takes both away. A server with scratch config, data
 * and state dirs of its own is what makes the files safe to write.
 */

const path = require('path');
const {
  describeE2E,
  openSession,
  waitForCondition,
  openMenuLabels,
  closeMenu,
  noMenuOpen,
  settled,
} = require('./helpers');
const {
  CONFIG_URL,
  startConfigServer,
  tmuxyCli,
  unsetConfigVariable,
} = require('./helpers/config-server');

const PLUGIN = 'e2e-look';
const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', PLUGIN);
const ITEM = 'e2e-look.clock';
const SAYS = 'E2E-e2e-look-home';

/**
 * Where the status line draws `id`: its area, its text, whether its box is
 * inside the line, and which half of the line it sits in. Null when not drawn.
 */
const drawnAt = (page, id) =>
  page.evaluate((itemId) => {
    const line = document.querySelector('[data-testid="tmux-status-bar"]');
    const item = line?.querySelector(`[data-item="${itemId}"]`);
    if (!item) return null;
    const box = item.getBoundingClientRect();
    const bar = line.getBoundingClientRect();
    const middle = (bar.left + bar.right) / 2;
    return {
      area: item.getAttribute('data-area'),
      text: item.textContent,
      inside: box.width > 0 && box.left >= bar.left && box.right <= bar.right && box.top >= bar.top,
      half: box.right <= middle ? 'left' : box.left >= middle ? 'right' : 'both',
    };
  }, id);

async function waitDrawn(page, what, test) {
  let seen = null;
  await waitForCondition(
    page,
    async () => test((seen = await drawnAt(page, ITEM))),
    20000,
    `${what} (last: ${JSON.stringify(seen)})`,
  );
  return seen;
}

/** The labels of the app menu's top level, read with it open, then closed. */
async function appMenu(page) {
  await waitForCondition(page, () => noMenuOpen(page), 5000, 'the previous menu to close');
  await page.click('.app-menu-button');
  const labels = await openMenuLabels(page);
  await closeMenu(page);
  return labels;
}

const showsHello = async (page) =>
  (await appMenu(page)).some((l) => l.startsWith('E2E Look Hello'));

describeE2E('Scenario 31e: a plugin in the layout, and its preset', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    try {
      tmuxyCli('plugin', 'remove', PLUGIN);
    } catch {
      // Already removed by the test.
    }
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('a linked plugin adds a status item and a menu entry; its preset moves the item; removed, both go', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });

    const gate = tmuxyCli('plugin', 'install', '--path', FIXTURE, '--yes');
    expect(gate).toContain(`linked ${PLUGIN}`);

    const placed = await waitDrawn(
      page,
      'the plugin item to show in status.right, run in its own directory',
      (seen) => seen?.inside && seen.text === SAYS && seen.area === 'status.right',
    );
    expect(placed.half).toBe('right');
    await waitForCondition(page, () => showsHello(page), 10000, 'the app menu to show the entry');

    const dryRun = JSON.parse(tmuxyCli('preset', 'apply', `${PLUGIN}:left`, '--dry-run', '--json'));
    expect(dryRun.areas.map((change) => change.area).sort()).toEqual([
      'status.left',
      'status.right',
    ]);
    const unmoved = await settled(() => drawnAt(page, ITEM), {
      what: 'where the item is after a dry run',
    });
    expect(unmoved.area).toBe('status.right');

    tmuxyCli('preset', 'apply', `${PLUGIN}:left`);
    const moved = await waitDrawn(
      page,
      'the preset to move the item to status.left',
      (seen) => seen?.inside && seen.area === 'status.left',
    );
    expect(moved.half).toBe('left');
    expect(moved.text).toBe(SAYS);

    tmuxyCli('plugin', 'remove', PLUGIN);
    await waitDrawn(page, 'the item to leave the status line', (seen) => seen === null);
    await waitForCondition(
      page,
      async () => !(await showsHello(page)),
      10000,
      'the app menu to drop the entry',
    );
  });
});
