/**
 * The phone's areas from the layout (docs/CUSTOMIZATION.md, docs/PHONE.md):
 * with no `ui.toml` the bottom sheet's views and the key row are the ones the
 * phone has always drawn; a `ui.toml` that hides a view, reorders the keys
 * and adds a key of the user's own changes both, and a tap on that key runs
 * its action. A server with scratch config, data and state dirs of its own
 * is what makes the config dir safe to write.
 */

const fs = require('fs');
const path = require('path');
const { PHONE, phoneContext, waitForPhoneGrid } = require('./helpers/phone');
const { describeE2E, openSession, waitForCondition } = require('./helpers');
const {
  CONFIG_URL,
  CONFIG_DIR,
  startConfigServer,
  unsetConfigVariable,
} = require('./helpers/config-server');
const { tmuxExec } = require('./helpers/tmux-socket');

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
  },
);
