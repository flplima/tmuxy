/**
 * A sidebar's panels from ui.toml (docs/CUSTOMIZATION.md): a `list` panel
 * added to the left sidebar brings a switcher into the column's title;
 * picking the panel shows the rows its script prints, inside the column; a
 * click on a row runs its action (a new tab); picking the tree again shows
 * the tree. A `pane` panel added to the right sidebar runs its program in
 * the column, and that program keeps running while another panel is shown.
 * A `page` panel shows its HTML file in the preview's sandboxed frame.
 * A server with scratch config, data and state dirs of its own is what makes
 * the files safe to write.
 */

const fs = require('fs');
const path = require('path');
const {
  describeE2E,
  openSession,
  openSidebarKeyboard,
  waitForCondition,
  waitForWindowCount,
} = require('./helpers');
const {
  CONFIG_URL,
  CONFIG_DIR,
  startConfigServer,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { previewFrame } = require('./helpers/preview-widget');
const { settled, waitUntil } = require('./helpers/wait');

const UI_TOML = `
[areas."sidebar.left"]
add = ["user.rows"]

[items."user.rows"]
kind = "panel"
view = "list"
title = "Rows"
exec = ["./e2e-panel.sh"]
interval = 1
`;

const SCRIPT = `#!/bin/sh
printf '[{"label": "Open a tab", "action": "core.tab.new", "badge": "1"}, {"label": "Second row", "description": "plain"}]\\n'
`;

/** Each element matching `selector` that is drawn inside the left column: its text. */
const shownInColumn = (page, selector) =>
  page.evaluate((sel) => {
    const column = document.querySelector('.sidebar-column-left');
    if (!column) return [];
    const c = column.getBoundingClientRect();
    return [...column.querySelectorAll(sel)]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.left >= c.left - 0.5 &&
          r.right <= c.right + 0.5 &&
          r.top >= c.top - 0.5 &&
          r.bottom <= c.bottom + 0.5
        );
      })
      .map((el) => el.textContent);
  }, selector);

/** The switcher's buttons drawn in `side`'s title, by panel id. */
const switcherTabs = (page, side = 'left') =>
  page.evaluate(
    (s) =>
      [...document.querySelectorAll(`[data-testid="sidebar-title-${s}"] [role="tab"]`)]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .map((el) => ({ id: el.dataset.item, selected: el.getAttribute('aria-selected') })),
    side,
  );

const PANE_TOML = `
[areas."sidebar.right"]
add = ["user.job"]

[items."user.job"]
kind = "panel"
view = "pane"
title = "Job"
exec = ["sh", "-c", "echo job-$$; exec sleep 600"]
`;

/** The pane the right column draws and what it shows, when it is drawn inside the column. */
const rightTerminal = (page) =>
  page.evaluate(() => {
    const column = document.querySelector('.sidebar-column-right');
    const term = column?.querySelector('.sidebar-terminal');
    if (!column || !term) return null;
    const c = column.getBoundingClientRect();
    const r = term.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.left < c.left - 0.5 || r.right > c.right + 0.5) {
      return null;
    }
    return { paneId: term.getAttribute('data-pane-id'), text: term.textContent };
  });

describeE2E('Scenario 31e: sidebar panels from ui.toml', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('a list panel joins the left sidebar: switch to it, run a row, switch back to the tree', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });

    fs.writeFileSync(path.join(CONFIG_DIR, 'e2e-panel.sh'), SCRIPT, { mode: 0o755 });
    fs.writeFileSync(path.join(CONFIG_DIR, 'ui.toml'), UI_TOML);

    await openSidebarKeyboard(page, 'left');
    await waitForCondition(
      page,
      async () => (await shownInColumn(page, '[data-testid="sidebar-tree"]')).length === 1,
      15000,
      'the tree to show in the left column',
    );
    let tabs = [];
    await waitForCondition(
      page,
      async () => (tabs = await switcherTabs(page)).length === 2,
      20000,
      `the switcher to show both panels (last: ${JSON.stringify(tabs)})`,
    );
    expect(tabs).toEqual([
      { id: 'core.panel.tree', selected: 'true' },
      { id: 'user.rows', selected: 'false' },
    ]);

    await page.click('[data-testid="sidebar-title-left"] [role="tab"][data-item="user.rows"]');
    let rows = [];
    await waitForCondition(
      page,
      async () => (rows = await shownInColumn(page, '.sidebar-list-row')).length === 2,
      20000,
      `the list's two rows to show inside the column (last: ${JSON.stringify(rows)})`,
    );
    expect(rows[0]).toContain('Open a tab');
    expect(rows[1]).toContain('Second row');
    expect(
      await settled(() => shownInColumn(page, '[data-testid="sidebar-tree"]'), {
        what: 'the tree in the left column, beside the list',
      }),
    ).toEqual([]);

    const before = await page.evaluate(
      () => document.querySelectorAll('.tab-name:not(.tab-add)').length,
    );
    await page.click('.sidebar-column-left .sidebar-list-row:first-child');
    await waitForWindowCount(page, before + 1);

    await page.click(
      '[data-testid="sidebar-title-left"] [role="tab"][data-item="core.panel.tree"]',
    );
    await waitForCondition(
      page,
      async () => (await shownInColumn(page, '[data-testid="sidebar-tree"]')).length === 1,
      15000,
      'the tree to show again',
    );
    expect(
      await settled(() => shownInColumn(page, '.sidebar-list-row'), {
        what: "the list's rows in the left column, beside the tree",
      }),
    ).toEqual([]);
  });

  test('a pane panel runs its program in the right column and keeps it while hidden', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    fs.writeFileSync(path.join(CONFIG_DIR, 'ui.toml'), PANE_TOML);

    await openSidebarKeyboard(page, 'right');
    let shell = null;
    await waitForCondition(
      page,
      async () => (shell = await rightTerminal(page)) !== null,
      15000,
      'the shell to show in the right column',
    );
    await waitForCondition(
      page,
      async () => (await switcherTabs(page, 'right')).length === 2,
      20000,
      'the right switcher to show both panels',
    );

    const tab = (id) => `[data-testid="sidebar-title-right"] [role="tab"][data-item="${id}"]`;
    await page.click(tab('user.job'));
    let job = null;
    await waitForCondition(
      page,
      async () => {
        job = await rightTerminal(page);
        return job !== null && job.paneId !== shell.paneId && /job-\d+/.test(job.text);
      },
      20000,
      `the job's own pane to show in the column (last: ${JSON.stringify(job)})`,
    );
    const said = job.text.match(/job-\d+/)[0];

    await page.click(tab('core.panel.shell'));
    await waitForCondition(
      page,
      async () => (await rightTerminal(page))?.paneId === shell.paneId,
      20000,
      'the shell to come back into the column',
    );

    // Shown again, it is the same pane and the same process: it never stopped,
    // so what it printed first is still there once its content is drawn.
    await page.click(tab('user.job'));
    let again = null;
    await waitForCondition(
      page,
      async () => {
        again = await rightTerminal(page);
        return again?.paneId === job.paneId && again.text.includes(said);
      },
      20000,
      `the job's pane to come back showing ${said} (last: ${JSON.stringify(again)})`,
    );
  });

  test('a page panel shows its file in the preview frame, inside the column', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    fs.writeFileSync(
      path.join(CONFIG_DIR, 'board.html'),
      '<!doctype html><title>Board</title><h1 id="mark">board-ok</h1>',
    );
    fs.writeFileSync(
      path.join(CONFIG_DIR, 'ui.toml'),
      '[areas."sidebar.left"]\nadd = ["user.board"]\n\n' +
        '[items."user.board"]\nkind = "panel"\nview = "page"\npage = "board.html"\n',
    );

    await openSidebarKeyboard(page, 'left');
    await waitForCondition(
      page,
      async () => (await switcherTabs(page)).length === 2,
      20000,
      'the switcher to show both panels',
    );
    await page.click('[data-testid="sidebar-title-left"] [role="tab"][data-item="user.board"]');
    let heading = null;
    await waitForCondition(
      page,
      async () => {
        const frame = previewFrame(page);
        heading = frame
          ? await frame.$eval('#mark', (el) => el.textContent).catch(() => null)
          : null;
        return heading === 'board-ok';
      },
      20000,
      `the page to load in its frame (last: ${heading})`,
    );
    await waitUntil(async () => (await shownInColumn(page, 'iframe.preview-frame')).length === 1, {
      what: 'the preview frame drawn inside the left column',
    });

    // A click gives the page the keyboard, and it keeps it past the time a
    // press alone counts for: the column's pane is the one keys go to.
    await page.click('iframe.preview-frame');
    const hasKeyboard = () =>
      page.evaluate(() => document.activeElement?.matches('iframe.preview-frame') ?? false);
    await waitUntil(hasKeyboard, { what: 'the panel page to have the keyboard' });
    expect(await settled(hasKeyboard, { what: 'its keyboard', stableFor: 3000 })).toBe(true);
  });
});
