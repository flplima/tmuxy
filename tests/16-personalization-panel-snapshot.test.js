/**
 * A sidebar's picked panel survives a session snapshot (docs/TMUX-SIDEBAR-PANELS.md):
 * with a `ui.toml` that gives the left sidebar a second panel, a `pane` one,
 * the user picks it from the switcher, saves the session, kills it and
 * restores it with `tmuxy session restore`. The restored column shows the
 * picked panel again, its program started once by the panel's own path and
 * not brought back as a pane of its own.
 *
 * It runs on a server of its own (`isolatedServer`), with snapshots on and
 * a config dir it may write `ui.toml` into. The page watches a second
 * session, the one killed and restored; the server's first one keeps the
 * tmux server up meanwhile, as any other session of the user's would.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { getBrowser, waitForCondition, openSidebarKeyboard, sidebarShown } = require('./helpers');
const { TMUXY_PORT } = require('./helpers/config');
const { isolatedServer } = require('./helpers/snapshot-server');

const PORT = TMUXY_PORT + 201;
const SESSION = 'panels';
const PANEL = 'user.job';
const PANEL_TAG = `left/${PANEL}/${SESSION}`;

const UI_TOML = `
[areas."sidebar.left"]
add = ["${PANEL}"]

[items."${PANEL}"]
kind = "panel"
view = "pane"
title = "Job"
exec = ["sh", "-c", "echo job-$$; exec sleep 600"]
`;

/** The switcher's buttons drawn in the left column's title. */
const switcherTabs = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="sidebar-title-left"] [role="tab"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => ({ id: el.dataset.item, selected: el.getAttribute('aria-selected') })),
  );

/** The terminal the left column draws, when it is drawn inside the column. */
const leftTerminal = (page) =>
  page.evaluate(() => {
    const column = document.querySelector('.sidebar-column-left');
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

describe('Scenario 31f: the picked sidebar panel in a session snapshot', () => {
  const scratch = path.join(os.tmpdir(), `tmuxy-panel-snapshot-e2e-${process.pid}`);
  const stateDir = path.join(scratch, 'state');
  const srv = isolatedServer({
    port: PORT,
    socket: `tmuxy-panel-snapshot-${process.pid}`,
    stateDir,
  });
  let browser;
  let page;

  beforeAll(async () => {
    const configDir = path.join(scratch, 'config', 'tmuxy');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'ui.toml'), UI_TOML);
    browser = await getBrowser();
    await srv.start();
  }, 120000);

  afterAll(async () => {
    try {
      if (page) await page.close();
    } catch {
      // The page may already be gone with its server.
    }
    await srv.stop();
    srv.killTmux();
    fs.rmSync(scratch, { recursive: true, force: true });
  }, 60000);

  /** Every pane on the server that runs the picked panel. */
  const panelPanes = () =>
    srv
      .cli(['run', 'list-panes -a -F "#{pane_id} #{@tmuxy-panel}"'])
      .split('\n')
      .filter((line) => line.endsWith(` ${PANEL_TAG}`));

  /**
   * The sessions tmux has a client (the server's monitor for a page) attached
   * to; none while the first page is still starting the tmux server.
   */
  const attachedTo = () => {
    try {
      return srv.cli(['run', 'list-clients -F "#{client_session}"']).split('\n').filter(Boolean);
    } catch {
      return [];
    }
  };

  /** Show `session` in the page: attached, with its windows drawn. */
  async function show(session) {
    await page.goto(`${srv.url}/?session=${session}`);
    await waitForCondition(
      page,
      async () =>
        attachedTo().includes(session) &&
        (await page.evaluate(() => (window.app?.view?.().windows.length ?? 0) > 0)),
      60000,
      () => `the page to show session ${session}\nclients on: ${attachedTo().join(', ')}`,
    );
  }

  /** The left column open, the job panel picked in its switcher and its program on screen. */
  async function jobShown(what) {
    if (!(await sidebarShown(page, 'left'))) await openSidebarKeyboard(page, 'left');
    let tabs = [];
    let term = null;
    await waitForCondition(
      page,
      async () => {
        tabs = await switcherTabs(page);
        term = await leftTerminal(page);
        return (
          tabs.some((t) => t.id === PANEL && t.selected === 'true') &&
          term !== null &&
          /job-\d+/.test(term.text)
        );
      },
      30000,
      async () =>
        `${what}\nswitcher: ${JSON.stringify(tabs)}\nterminal: ${JSON.stringify(term)}\ncolumn: ${await page.evaluate(
          () => {
            const column = document.querySelector('.sidebar-column-left');
            const box = (el) => el && JSON.stringify(el.getBoundingClientRect());
            return `${box(column)} ${box(column?.querySelector('.sidebar-terminal'))} ${column?.innerHTML.slice(0, 600)}`;
          },
        )}\npanes: ${srv.cli(['run', 'list-panes -a -F "#{pane_id} #{session_name} #{@tmuxy-panel} #{pane_current_command}"'])}`,
    );
    return term;
  }

  test('the panel picked from the switcher comes back after save, kill and restore', async () => {
    // The tmux server starts with the first page's session.
    page = await browser.newPage();
    await show('main');
    srv.asOperator(`new-session -d -s ${SESSION}`);
    await show(SESSION);

    // 1. Pick the second panel from the switcher.
    await openSidebarKeyboard(page, 'left');
    await waitForCondition(
      page,
      () => sidebarShown(page, 'left'),
      15000,
      'the left sidebar to open',
    );
    await waitForCondition(
      page,
      async () => (await switcherTabs(page)).length === 2,
      20000,
      'the switcher to show both panels',
    );
    await page.click(`[data-testid="sidebar-title-left"] [role="tab"][data-item="${PANEL}"]`);
    await jobShown('the job panel to show in the left column');

    // 2. Save it, then kill it from another session, as the user would.
    srv.cli(['session', 'save', SESSION]);
    const latest = path.join(srv.snapshotDir, `${SESSION}.latest.json`);
    const saved = JSON.parse(fs.readFileSync(latest, 'utf8'));
    const column = saved.windows.find((w) => w.window_type === 'sidebar-left');
    expect(column?.options?.['@tmuxy-sidebar-panel']).toBe(PANEL);
    await show('main');
    srv.cli(['run', `kill-session -t ${SESSION}`]);
    await waitForCondition(
      page,
      () => panelPanes().length === 0,
      15000,
      () => `the killed session's panel pane to be gone\npanes: ${panelPanes().join(', ')}`,
    );

    // 3. Restore it: the column shows the job panel, its program started
    //    again by the panel's own path, and in one pane only.
    srv.cli(['session', 'restore', SESSION]);
    await show(SESSION);
    const restored = await jobShown('the restored column to show the job panel');
    await waitForCondition(
      page,
      () => {
        const panes = panelPanes();
        return panes.length === 1 && panes[0].startsWith(`${restored.paneId} `);
      },
      15000,
      () => `one pane to run the job panel, the one shown\npanes: ${panelPanes().join(', ')}`,
    );
  }, 240000);
});
