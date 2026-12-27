/**
 * A plugin opens a file type (`[[openers]]`, docs/PLUGIN-API-PAGES.md): typing
 * `tmuxy open rows.csv` shows the plugin's page with the file's content as
 * the page's data, and the page gets the file's changes with no reload. The
 * fixture plugins `tests/fixtures/plugins/e2e-openers` (a table) and
 * `e2e-openers-cards` (cards) both claim `.csv`, and are linked with `tmuxy
 * plugin install --path`. A server with scratch config, data and state dirs
 * of its own is what makes the install safe; its panes are pointed at them.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  openSession,
  pressEnter,
  splitPaneKeyboard,
  typeInTerminal,
  waitForShellPrompt,
  waitForTerminalText,
} = require('./helpers');
const {
  CONFIG_URL,
  paneDirs,
  startConfigServer,
  tmuxyCli,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { TMUXY_CLI } = require('./helpers/config');
const { tmuxExec } = require('./helpers/tmux-socket');
const { activePreview, previewFrame, waitForPage } = require('./helpers/preview-widget');
const { waitUntil } = require('./helpers/wait');

const FIXTURES = path.join(__dirname, 'fixtures', 'plugins');
const TABLES = 'e2e-openers';
const CARDS = 'e2e-openers-cards';

/** What the page's table shows, cell by cell, with whether each is drawn inside the frame; null while there is no table. */
const tableCells = (page) =>
  previewFrame(page)
    ?.evaluate(() =>
      [...document.querySelectorAll('#rows tr')].map((tr) =>
        [...tr.cells].map((td) => {
          const r = td.getBoundingClientRect();
          const drawn =
            r.width > 0 &&
            r.height > 0 &&
            r.bottom <= window.innerHeight &&
            r.right <= window.innerWidth;
          return { text: td.textContent, drawn };
        }),
      ),
    )
    .catch(() => null) ?? null;

/** The title the active pane's header shows, when it is drawn. */
const headerTitle = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('.pane-layout-item.pane-active .pane-tab-title');
    const r = el?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? el.textContent : null;
  });

describeE2E('Scenario: tmuxy open on a type a plugin opens', {}, (ctx) => {
  let stopServer = () => {};
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-open-'));
  });

  afterEach(async () => {
    for (const name of [TABLES, CARDS]) {
      try {
        tmuxyCli('plugin', 'remove', name);
      } catch {
        // Not installed by the test.
      }
    }
    await stopServer();
    stopServer = () => {};
    paneDirs({ toSuite: true });
    unsetConfigVariable();
    fs.rmSync(dir, { recursive: true, force: true });
  }, ctx.hookTimeout);

  /** A server of its own, the plugins linked, and a shell at the prompt. */
  const start = async (...plugins) => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    paneDirs();
    await openSession(ctx.page, ctx.session.name, CONFIG_URL);
    await ctx.page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    for (const name of plugins) {
      tmuxyCli('plugin', 'install', '--path', path.join(FIXTURES, name), '--yes');
    }
    await waitForShellPrompt(ctx.page);
  };

  const open = async (file) => {
    await typeInTerminal(ctx.page, `clear; ${TMUXY_CLI} open ${file}`);
    await pressEnter(ctx.page);
  };

  const dataFileOf = (paneId) =>
    tmuxExec(`show-options -pqv -t '${paneId}' @tmuxy-pane-preview-data`).trim();

  test("a .csv file opens as the plugin's table, follows the file with no reload, and the data file goes with the preview", async () => {
    await start(TABLES);
    const csv = path.join(dir, 'rows.csv');
    fs.writeFileSync(csv, 'name,qty\napple,3\npear,5\n');
    await open(csv);
    const { paneId, frame } = await waitForPage(ctx, 'Table');
    expect(frame.box.height).toBeGreaterThan(0);

    let cells = null;
    const showsRows = (rows) =>
      waitUntil(
        async () => {
          cells = await tableCells(ctx.page);
          return (
            cells !== null &&
            cells.length === rows.length &&
            cells.every((row, i) => row.every((c, j) => c.drawn && c.text === rows[i][j]))
          );
        },
        { what: `the page to draw ${JSON.stringify(rows)}`, saw: () => JSON.stringify(cells) },
      );
    await showsRows([
      ['name', 'qty'],
      ['apple', '3'],
      ['pear', '5'],
    ]);
    let title = null;
    await waitUntil(async () => (title = await headerTitle(ctx.page)) === 'rows.csv', {
      what: 'the header to name rows.csv',
      saw: () => JSON.stringify(title),
    });

    const data = dataFileOf(paneId);
    expect(data).toContain(path.join(`${TABLES}.state`, 'openers'));
    expect(fs.existsSync(data)).toBe(true);
    const marker = await previewFrame(ctx.page).evaluate(() => window.marker);

    fs.appendFileSync(csv, 'plum,7\n');
    await showsRows([
      ['name', 'qty'],
      ['apple', '3'],
      ['pear', '5'],
      ['plum', '7'],
    ]);
    await waitUntil(
      async () => (await previewFrame(ctx.page)?.evaluate(() => window.marker)) === marker,
      {
        what: 'the page to keep the marker it set when it loaded',
      },
    );
    await waitUntil(async () => (await activePreview(ctx.page)).frames === 1, {
      what: 'one page frame in the pane: the page was not loaded again',
    });

    await ctx.page.keyboard.press('Control+c');
    await waitUntil(async () => !(await activePreview(ctx.page)).widget, {
      what: 'the preview to close',
    });
    await waitUntil(() => !fs.existsSync(data) && !fs.existsSync(path.dirname(data)), {
      what: 'the data file to be removed with the preview',
    });
  }, 180000);

  test('a method of the plugin reads the file the pane opened: tmuxy pane call, typed in another pane, changes what the page draws with no reload', async () => {
    await start(TABLES);
    const csv = path.join(dir, 'rows.csv');
    fs.writeFileSync(csv, 'name,qty\napple,3\npear,5\n');
    await open(csv);
    const { paneId } = await waitForPage(ctx, 'Table');
    expect(tmuxExec(`show-options -pqv -t '${paneId}' @tmuxy-pane-preview-source`).trim()).toBe(
      fs.realpathSync(csv),
    );

    let cells = null;
    const showsRows = (rows) =>
      waitUntil(
        async () => {
          cells = await tableCells(ctx.page);
          return (
            cells !== null &&
            cells.length === rows.length &&
            cells.every((row, i) => row.every((c, j) => c.drawn && c.text === rows[i][j]))
          );
        },
        { what: `the page to draw ${JSON.stringify(rows)}`, saw: () => JSON.stringify(cells) },
      );
    await showsRows([
      ['name', 'qty'],
      ['apple', '3'],
      ['pear', '5'],
    ]);
    const marker = await previewFrame(ctx.page).evaluate(() => window.marker);

    await splitPaneKeyboard(ctx.page, 'horizontal');
    await waitForShellPrompt(ctx.page);
    await typeInTerminal(ctx.page, `clear; ${TMUXY_CLI} pane call ${paneId} count`);
    await pressEnter(ctx.page);
    await showsRows([['rows counted', '3']]);
    await waitUntil(
      async () => (await previewFrame(ctx.page)?.evaluate(() => window.marker)) === marker,
      { what: 'the page to keep the marker it set when it loaded' },
    );
  }, 180000);

  test('two plugins open .csv: the pane asks, the answer is kept, and the next open asks nothing', async () => {
    await start(TABLES, CARDS);
    const csv = path.join(dir, 'rows.csv');
    fs.writeFileSync(csv, 'name,qty\napple,3\n');
    await open(csv);
    await waitForTerminalText(ctx.page, 'Several plugins open .csv files', 30000);
    await waitForTerminalText(ctx.page, `1) ${TABLES}`, 30000);
    await waitForTerminalText(ctx.page, `2) ${CARDS}`, 30000);

    await typeInTerminal(ctx.page, '2');
    await pressEnter(ctx.page);
    await waitForPage(ctx, 'Cards');
    const kind = () =>
      previewFrame(ctx.page)
        ?.evaluate(() => {
          const r = document.getElementById('kind').getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? document.getElementById('kind').textContent : null;
        })
        .catch(() => null) ?? null;
    await waitUntil(async () => (await kind()) === 'CARDS-PAGE', {
      what: "the cards plugin's page to be drawn",
    });
    expect(JSON.parse(tmuxyCli('plugin', 'open-with', '--json')).extensions).toEqual([
      { extension: 'csv', plugins: [TABLES, CARDS], pick: CARDS },
    ]);

    await ctx.page.keyboard.press('Control+c');
    await waitUntil(async () => !(await activePreview(ctx.page)).widget, {
      what: 'the preview to close',
    });
    await waitForShellPrompt(ctx.page);

    // Nothing is asked now: a question would stop here, and no page would come.
    await open(csv);
    await waitForPage(ctx, 'Cards');
    await waitUntil(async () => (await kind()) === 'CARDS-PAGE', {
      what: "the cards plugin's page to be drawn again",
    });
  }, 240000);
});
