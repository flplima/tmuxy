/**
 * The phone's areas from the layout (docs/CUSTOMIZATION.md, docs/PHONE.md):
 * with no `ui.toml` the bottom sheet's views and the key row are the ones the
 * phone has always drawn; a `ui.toml` that hides a view, reorders the keys
 * and adds a key of the user's own changes both, and a tap on that key runs
 * its action. Held sideways, an empty key row leaves its height to the
 * terminal. Customize opens on the phone as a tab of its own, and a tap
 * there edits the key row. A server with scratch config, data and state
 * dirs of its own is what makes the config dir safe to write.
 */

const fs = require('fs');
const path = require('path');
const { PHONE, phoneContext, waitForPhoneGrid } = require('./helpers/phone');
const { describeE2E, openSession, waitForCondition, tmuxyCli } = require('./helpers');
const {
  CONFIG_URL,
  CONFIG_DIR,
  startConfigServer,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { tmuxExec } = require('./helpers/tmux-socket');
const { tmuxWindow } = require('./helpers/tmux-read');

const UI_TOML = `
[areas."phone.bottom"]
hide = ["core.phone.menu"]

[areas."phone.keys"]
items = ["core.phone.key.enter", "core.phone.key.esc", "user.new-tab"]

[items."user.new-tab"]
kind = "action"
title = "new"
action = "core.tab.new"
`;

/**
 * What the phone draws of `area`, in order: each item's id, its label and
 * its box, for those on screen inside `container`.
 */
const drawnItems = (page, area, container) =>
  page.evaluate(
    ({ areaId, containerSelector }) => {
      const box = document.querySelector(containerSelector)?.getBoundingClientRect();
      if (!box) return [];
      return [...document.querySelectorAll(`button[data-area="${areaId}"]`)]
        .map((el) => ({
          id: el.dataset.item,
          label: el.textContent,
          r: el.getBoundingClientRect(),
        }))
        .filter(
          ({ r }) =>
            r.width > 0 &&
            r.height > 0 &&
            r.left >= box.left - 0.5 &&
            r.right <= box.right + 0.5 &&
            r.top >= box.top - 0.5 &&
            r.bottom <= box.bottom + 0.5,
        )
        .map(({ id, label, r }) => ({
          id,
          label,
          top: r.top,
          height: r.height,
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
        }));
    },
    { areaId: area, containerSelector: container },
  );

const SIDEWAYS = { width: 844, height: 390 };

/** The sideways terminal as drawn: its cell, tmux's line (its last row), the key row. */
const sidewaysBoxes = async (page) => {
  const seen = await page.evaluate(() => {
    const box = (s) => document.querySelector(s)?.getBoundingClientRect();
    return {
      tab: window.app?.view().activeTabId ?? null,
      sideways: document.querySelector('.phone-side') !== null,
      rowHeight: box('.pane-active .terminal-line')?.height ?? null,
      bodyBottom: box('.app-body-phone')?.bottom ?? null,
      lineBottom: box('.phone-pty .tmux-status-bar')?.bottom ?? null,
      keysTop: box('.key-row')?.top ?? null,
    };
  });
  const size = seen.tab ? tmuxWindow(seen.tab) : null;
  return { ...seen, cols: size?.width, rows: size?.height };
};

/** Wait until the sideways terminal satisfies `ready`; resolves to what it draws. */
async function waitForSideways(page, ready, why) {
  let seen = null;
  await waitForCondition(
    page,
    async () => {
      seen = await sidewaysBoxes(page);
      return seen.sideways && seen.cols === 80 && seen.lineBottom !== null && ready(seen);
    },
    20000,
    () => `${why} (last: ${JSON.stringify(seen)})`,
  );
  return seen;
}

const SHEET = '[data-testid="phone-bottom"]';
const KEYS = '.key-row';

/** Wait until `area` draws exactly `ids`, in order; resolves to what it draws. */
async function waitForItems(page, area, container, ids, why) {
  let seen = [];
  await waitForCondition(
    page,
    async () => {
      seen = await drawnItems(page, area, container);
      return JSON.stringify(seen.map((s) => s.id)) === JSON.stringify(ids);
    },
    15000,
    why,
  );
  return seen;
}

describeE2E(
  'Scenario 31g: the phone sheet and key row from ui.toml',
  { context: phoneContext(PHONE) },
  (ctx) => {
    let stopServer = () => {};

    afterEach(async () => {
      await stopServer();
      stopServer = () => {};
      unsetConfigVariable();
    }, ctx.hookTimeout);

    test('ui.toml hides a sheet view, reorders the keys and adds one that opens a tab', async () => {
      unsetConfigVariable();
      stopServer = await startConfigServer();
      const page = ctx.page;
      const session = ctx.session.name;
      await openSession(page, session, CONFIG_URL);
      await waitForPhoneGrid(page);

      await waitForItems(
        page,
        'phone.bottom',
        SHEET,
        ['core.phone.menu', 'core.phone.tree', 'core.phone.dock'],
        'the sheet’s three views by default',
      );
      const defaults = await waitForItems(
        page,
        'phone.keys',
        KEYS,
        [
          'esc',
          'tab',
          'ctrl',
          'alt',
          'prefix',
          'keyboard',
          'left',
          'up',
          'down',
          'right',
          'enter',
          'mic',
        ].map((k) => `core.phone.key.${k}`),
        'the twelve keys by default',
      );
      // Two rows of six.
      expect(new Set(defaults.map((k) => Math.round(k.top))).size).toBe(2);

      fs.writeFileSync(path.join(CONFIG_DIR, 'ui.toml'), UI_TOML);

      await waitForItems(
        page,
        'phone.bottom',
        SHEET,
        ['core.phone.tree', 'core.phone.dock'],
        'the menu view to leave the sheet',
      );
      const keys = await waitForItems(
        page,
        'phone.keys',
        KEYS,
        ['core.phone.key.enter', 'core.phone.key.esc', 'user.new-tab'],
        'the key row from ui.toml',
      );
      expect(keys.map((k) => k.label)).toEqual(['⏎', 'esc', 'new']);
      // One row, every key as tall as the others.
      expect(new Set(keys.map((k) => Math.round(k.top))).size).toBe(1);
      expect(new Set(keys.map((k) => Math.round(k.height))).size).toBe(1);

      const windows = () =>
        Number(tmuxExec(`display-message -t ${session} -p "#{session_windows}"`).trim());
      const before = windows();
      await page.touchscreen.tap(keys[2].x, keys[2].y);
      await waitForCondition(
        page,
        async () => windows() === before + 1,
        10000,
        'the new key to open a tab',
      );
    });

    test('Customize opens as a tab of its own, and a tap there hides a key', async () => {
      unsetConfigVariable();
      stopServer = await startConfigServer();
      const page = ctx.page;
      await openSession(page, ctx.session.name, CONFIG_URL);
      await waitForPhoneGrid(page);
      const keys = [
        'esc',
        'tab',
        'ctrl',
        'alt',
        'prefix',
        'keyboard',
        'left',
        'up',
        'down',
        'right',
        'enter',
        'mic',
      ].map((k) => `core.phone.key.${k}`);
      await waitForItems(page, 'phone.keys', KEYS, keys, 'the twelve keys by default');

      const pane = await page.evaluate(() => window.app?.view().activePaneId);
      tmuxyCli(['ui', 'run', 'core.customize.toggle', '--pane', pane]);
      let seen = null;
      await waitForCondition(
        page,
        async () => {
          seen = await page.evaluate(() => {
            const r = document
              .querySelector('[data-testid="customize-panel"]')
              ?.getBoundingClientRect();
            const tab = document
              .querySelector('[role="tab"][aria-selected="true"]')
              ?.getAttribute('aria-label');
            return r ? { left: r.left, right: r.right, width: r.width, tab } : null;
          });
          return !!seen && seen.width > 0 && seen.left >= 0 && seen.right <= PHONE.width + 0.5;
        },
        15000,
        () => `the Customize panel across the phone (last: ${JSON.stringify(seen)})`,
      );

      const hide = page
        .locator('[data-customize-area="phone.keys"] [data-customize-item="core.phone.key.mic"]')
        .getByRole('button', { name: 'Hide mic' });
      await hide.scrollIntoViewIfNeeded();
      const box = await hide.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await waitForItems(page, 'phone.keys', KEYS, keys.slice(0, -1), 'the mic key to go');
    });

    test('held sideways, an emptied key row leaves its height to the terminal', async () => {
      unsetConfigVariable();
      stopServer = await startConfigServer();
      const page = ctx.page;
      await page.setViewportSize(SIDEWAYS);
      await openSession(page, ctx.session.name, CONFIG_URL);

      const withKeys = await waitForSideways(
        page,
        (s) => s.keysTop !== null && s.rowHeight !== null && s.lineBottom <= s.keysTop + 1,
        'the terminal over the key row',
      );
      expect(withKeys.rows).toBe(24);

      fs.writeFileSync(path.join(CONFIG_DIR, 'ui.toml'), '[areas."phone.keys"]\nitems = []\n');

      // The grid is 24 rows whatever the screen, so the room goes to the row
      // height: the line ends where the keys were, within a pixel per row.
      const without = await waitForSideways(
        page,
        (s) => s.keysTop === null && s.rowHeight > withKeys.rowHeight,
        'taller rows once the key row is gone',
      );
      expect(without.lineBottom).toBeGreaterThan(withKeys.keysTop);
      expect(without.lineBottom).toBeLessThanOrEqual(without.bodyBottom);
      expect(without.bodyBottom - without.lineBottom).toBeLessThan(25);
      expect(without.rows).toBe(24);
    });
  },
);
