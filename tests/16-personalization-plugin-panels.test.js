/**
 * A plugin's `pane` and `page` sidebar panels (docs/PLUGINS-UI.md): the
 * fixture plugin `tests/fixtures/plugins/e2e-panels`, linked with `tmuxy
 * plugin install --path`, adds two panels to the right sidebar. Picking the
 * `pane` panel shows its program's output in the column, run in the
 * plugin's directory with its environment; picking the `page` panel shows
 * its file in the preview's frame, and the page shows what the plugin's own
 * command writes to its data file, in the plugin's state dir, with no
 * reload. Removing the plugin takes both out of the
 * switcher, and the column goes back to the shell. A server with scratch
 * config, data and state dirs of its own is what makes the files safe to
 * write; its panes are pointed at them, as a lone server's are.
 */

const path = require('path');
const { describeE2E, openSession, openSidebarKeyboard, waitForCondition } = require('./helpers');
const {
  CONFIG_URL,
  paneDirs,
  startConfigServer,
  tmuxyCli,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { previewFrame, watchDrawnText } = require('./helpers/preview-widget');
const { waitUntil } = require('./helpers/wait');

const PLUGIN = 'e2e-panels';
const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', PLUGIN);
const SAYS = 'PANEL-e2e-panels-home';

/** The switcher's buttons drawn in the right column's title, by panel id. */
const switcherTabs = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="sidebar-title-right"] [role="tab"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => el.dataset.item),
  );

/** The terminal the right column draws, when it is drawn inside the column: its pane and text. */
const rightTerminal = (page) =>
  page.evaluate(() => {
    const column = document.querySelector('.sidebar-column-right');
    const term = column?.querySelector('.sidebar-terminal');
    if (!column || !term) return null;
    const c = column.getBoundingClientRect();
    const r = term.getBoundingClientRect();
    const inside =
      r.width > 0 &&
      r.height > 0 &&
      r.left >= c.left - 0.5 &&
      r.right <= c.right + 0.5 &&
      r.top >= c.top - 0.5 &&
      r.bottom <= c.bottom + 0.5;
    return inside ? { paneId: term.getAttribute('data-pane-id'), text: term.textContent } : null;
  });

/**
 * What the plugin's page shows of its data, where the user reads it: the
 * line's text when it is drawn inside the frame, and the page's own mark,
 * new at every load. Null while there is no such line.
 */
const dataLine = (page) =>
  previewFrame(page)
    ?.evaluate(() => {
      const r = document.getElementById('data').getBoundingClientRect();
      const drawn = r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
      return drawn
        ? { text: document.getElementById('data').textContent, loaded: window.loaded }
        : null;
    })
    .catch(() => null) ?? null;

/** Whether the preview frame is drawn inside the right column. */
const frameInColumn = (page) =>
  page.evaluate(() => {
    const column = document.querySelector('.sidebar-column-right');
    const frame = column?.querySelector('iframe.preview-frame');
    if (!column || !frame) return false;
    const c = column.getBoundingClientRect();
    const r = frame.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.left >= c.left - 0.5 && r.right <= c.right + 0.5;
  });

describeE2E("Scenario 31e: a plugin's pane and page panels", {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    try {
      tmuxyCli('plugin', 'remove', PLUGIN);
    } catch {
      // Already removed by the test.
    }
    await stopServer();
    stopServer = () => {};
    paneDirs({ toSuite: true });
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test("a linked plugin's pane panel shows its program in the sidebar, its page panel its page; removed, both go", async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    paneDirs();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });

    const gate = tmuxyCli('plugin', 'install', '--path', FIXTURE, '--yes');
    expect(gate).toContain(`linked ${PLUGIN}`);

    await openSidebarKeyboard(page, 'right');
    let shell = null;
    await waitForCondition(
      page,
      async () => (shell = await rightTerminal(page)) !== null,
      15000,
      'the shell to show in the right column',
    );
    let tabs = [];
    await waitForCondition(
      page,
      async () => (tabs = await switcherTabs(page)).length === 3,
      20000,
      `the switcher to offer the plugin's two panels (last: ${JSON.stringify(tabs)})`,
    );
    expect(tabs).toEqual(['core.panel.shell', 'e2e-panels.top', 'e2e-panels.site']);

    const tab = (id) => `[data-testid="sidebar-title-right"] [role="tab"][data-item="${id}"]`;
    await page.click(tab('e2e-panels.top'));
    let top = null;
    await waitForCondition(
      page,
      async () => {
        top = await rightTerminal(page);
        return top !== null && top.paneId !== shell.paneId && top.text.includes(SAYS);
      },
      20000,
      `the plugin's program to print in its own pane, in the column (last: ${JSON.stringify(top)})`,
    );

    // Every frame from the click until the page is drawn is read: the
    // panel's widget pane never shows its marker lines as text.
    const stopWatching = await watchDrawnText(page, ['__TMUXY_']);
    await page.click(tab('e2e-panels.site'));
    let heading = null;
    await waitForCondition(
      page,
      async () => {
        const frame = previewFrame(page);
        heading = frame
          ? await frame.$eval('#mark', (el) => el.textContent).catch(() => null)
          : null;
        return heading === 'plugin-page-ok';
      },
      20000,
      `the plugin's page to load in its frame (last: ${heading})`,
    );
    await waitUntil(() => frameInColumn(page), {
      what: 'the preview frame drawn inside the right column',
    });
    const watched = await stopWatching();
    expect(watched.frames).toBeGreaterThan(0);
    expect(watched.seen).toEqual({ __TMUXY_: [] });

    // The page's data file is in the plugin's state dir. It is not there
    // yet. The plugin's own command writes it, twice: the page shows each
    // value, and it is the same page, never loaded again.
    let line = null;
    const showsData = (text) =>
      waitUntil(async () => (line = await dataLine(page))?.text === text, {
        what: `the plugin's page to show "${text}"`,
        saw: () => JSON.stringify(line),
        deadline: 20000,
      });
    await showsData('data: undefined');
    const { loaded } = line;
    tmuxyCli('plugin', 'e2e-panels-data', '7');
    await showsData('data: {"done":7}');
    tmuxyCli('plugin', 'e2e-panels-data', '8');
    await showsData('data: {"done":8}');
    expect(line.loaded).toBe(loaded);

    await page.click(tab('e2e-panels.top'));
    await waitForCondition(
      page,
      async () => (await rightTerminal(page))?.paneId === top.paneId,
      20000,
      "the plugin's pane to come back into the column",
    );

    tmuxyCli('plugin', 'remove', PLUGIN);
    await waitForCondition(
      page,
      async () => (tabs = await switcherTabs(page)).length === 0,
      20000,
      `the switcher to drop the plugin's panels (last: ${JSON.stringify(tabs)})`,
    );
    let after = null;
    await waitForCondition(
      page,
      async () => {
        after = await rightTerminal(page);
        return after !== null && after.paneId === shell.paneId && !after.text.includes(SAYS);
      },
      20000,
      `the shell to come back into the column (last: ${JSON.stringify(after)})`,
    );
  });
});
