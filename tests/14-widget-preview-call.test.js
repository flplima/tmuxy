/**
 * A page calls its plugin's methods (`tmuxy.call`), and a titled method is in
 * the pane's menu and the palette (docs/PLUGIN-API-PAGES.md, "Page methods").
 * The fixture plugin `tests/fixtures/plugins/e2e-methods` is linked the way a
 * user links one, its page opened with `tmuxy open` and a data file. The page
 * gets no answer: what a method changes is what the page draws, through its
 * data file, in the same page. The three ways in are one test: the page's
 * button, the pane's menu and the palette, and `tmuxy pane call` typed in
 * another pane.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  openSession,
  waitForCondition,
  waitForPaneCount,
  waitForShellPrompt,
  splitPaneKeyboard,
  typeInTerminal,
  pressEnter,
} = require('./helpers');
const {
  CONFIG_URL,
  paneDirs,
  startConfigServer,
  tmuxyCli,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { TMUXY_CLI } = require('./helpers/config');
const { clickInPage, openPreview, previewFrame, waitForPage } = require('./helpers/preview-widget');
const { waitUntil } = require('./helpers/wait');
const { appChord } = require('./helpers/platform');

const PLUGIN = 'e2e-methods';
const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', PLUGIN);
const PALETTE = '[data-testid="command-palette"]';
const RESET = 'Reset board';

describeE2E('Scenario: a page calls its plugin methods', {}, (ctx) => {
  let stopServer = () => {};
  let dir;

  afterEach(async () => {
    const stop = stopServer;
    stopServer = () => {};
    try {
      tmuxyCli('plugin', 'remove', PLUGIN);
    } catch {
      // Not installed, or already removed.
    }
    await stop();
    paneDirs({ toSuite: true });
    unsetConfigVariable();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }, ctx.hookTimeout);

  /** The data line the user reads in the page's frame, when it is drawn inside the frame; null while it is not. */
  const dataLine = () =>
    previewFrame(ctx.page)
      ?.evaluate(() => {
        const r = document.getElementById('data').getBoundingClientRect();
        const drawn = r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
        return drawn
          ? { text: document.getElementById('data').textContent, loaded: window.loaded }
          : null;
      })
      .catch(() => null) ?? null;

  /**
   * Wait until the page draws `text`, as the page that carries `mark` (its
   * own, set at load: a page loaded again has another); resolves with the
   * page's mark.
   */
  const showsData = async (text, mark) => {
    let line = null;
    await waitUntil(
      async () =>
        (line = await dataLine())?.text === text && (mark === undefined || line.loaded === mark),
      {
        what: `the page to draw "${text}"${mark === undefined ? '' : ' as the same page'}`,
        saw: () => JSON.stringify(line),
        deadline: 30000,
      },
    );
    return line.loaded;
  };

  /** The rows the palette lists, as drawn inside its list. */
  const paletteLabels = () =>
    ctx.page.evaluate((selector) => {
      const list = document.querySelector(`${selector} [role="listbox"]`)?.getBoundingClientRect();
      if (!list) return [];
      return [...document.querySelectorAll(`${selector} [role="option"]`)]
        .filter((row) => {
          const r = row.getBoundingClientRect();
          return r.height > 0 && r.top >= list.top - 1 && r.bottom <= list.bottom + 1;
        })
        .map((row) => row.querySelector('.command-palette-label')?.textContent ?? '');
    }, PALETTE);

  test('the button, the pane menu, the palette and tmuxy pane call each change the same page', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-call-'));
    const dataFile = path.join(dir, 'board.json');
    fs.writeFileSync(dataFile, '{"last":{"name":"start"}}\n');

    unsetConfigVariable();
    stopServer = await startConfigServer();
    paneDirs();
    await openSession(ctx.page, ctx.session.name, CONFIG_URL);
    await ctx.page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitForShellPrompt(ctx.page);

    const gate = tmuxyCli('plugin', 'install', '--path', FIXTURE, '--yes');
    expect(gate).toContain(`linked ${PLUGIN}`);

    await openPreview(ctx, `${path.join(FIXTURE, 'pages', 'board.html')} --data ${dataFile}`);
    const { paneId } = await waitForPage(ctx, 'Board');
    const loaded = await showsData('data: {"last":{"name":"start"}}');

    // The page's button: tmuxy.call('rename', ...). The page gets no answer;
    // the method rewrote the data file, and the same page draws it.
    await clickInPage(ctx, 'rename');
    await showsData('data: {"last":{"name":"from-button"}}', loaded);

    // The pane's menu lists the titled method before "Close Preview".
    await ctx.page
      .locator(`.pane-wrapper[data-pane-id="${paneId}"] .pane-header`)
      .click({ button: 'right' });
    const item = ctx.page.locator('[role="menuitem"]', { hasText: RESET }).first();
    await item.waitFor({ state: 'visible', timeout: 15000 });
    const labels = await ctx.page.evaluate(() =>
      [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((el) =>
        el.textContent.trim(),
      ),
    );
    expect(labels.indexOf(RESET)).toBeGreaterThanOrEqual(0);
    // An item's text ends with its key hint ("Close Preview" with ctrl+c).
    const close = labels.findIndex((label) => label.startsWith('Close Preview'));
    expect(close).toBeGreaterThan(labels.indexOf(RESET));
    // A method that needs arguments has no entry.
    expect(labels.some((label) => label.includes('Rename...'))).toBe(false);
    await item.click();
    await showsData('data: {"reset":1}', loaded);

    // The palette, while this pane is the active one.
    await ctx.page.keyboard.press(appChord('K'));
    await ctx.page.waitForSelector(PALETTE, { timeout: 10000 });
    await ctx.page.keyboard.type(RESET);
    let rows = [];
    await waitForCondition(
      ctx.page,
      async () => (rows = await paletteLabels()).includes(RESET),
      15000,
      () => `the palette to list "${RESET}" (${JSON.stringify(rows)})`,
    );
    await ctx.page.keyboard.press('Enter');
    await waitForCondition(
      ctx.page,
      async () => !(await ctx.page.$(PALETTE)),
      10000,
      'the palette to close',
    );
    await showsData('data: {"reset":2}', loaded);

    // `tmuxy pane call`, typed in another pane, names this one.
    await splitPaneKeyboard(ctx.page, 'horizontal');
    await waitForPaneCount(ctx.page, 2, 15000);
    await waitForShellPrompt(ctx.page);
    await typeInTerminal(
      ctx.page,
      `clear; ${TMUXY_CLI} pane call ${paneId} rename '{"name":"from-cli"}'`,
    );
    await pressEnter(ctx.page);
    await showsData('data: {"last":{"name":"from-cli"}}', loaded);
  }, 240000);
});
