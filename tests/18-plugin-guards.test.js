/**
 * A plugin's `[[guards]]` are asked before the app closes a pane: a guard
 * that objects (exit 1) has the app's close dialog name its reason and its
 * `[plugin:guard]`, the same question a busy pane gets, so Escape keeps the
 * pane and Enter closes it.
 *
 * The plugin is linked against the suite's own scratch dirs (`tmuxEnv`), the
 * ones its server runs the guard with. The inventory is a global option on
 * the suite's socket, so the test leaves it as it found it.
 */

const fs = require('fs');
const {
  describeE2E,
  waitForShellPrompt,
  splitPaneKeyboard,
  waitForPaneCount,
  waitForCondition,
  tmuxRunAsOperator,
} = require('./helpers');
const { writePluginDir, pluginCli, knownActions } = require('./helpers/plugins');

const PLUGIN = 'e2e-guards';

// The action only tells the test when the page has read the inventory the
// guard arrives in: a plugin with guards alone has nothing in a menu.
const MANIFEST = `[plugin]
api = 1
name = "${PLUGIN}"
version = "1.0.0"
description = "Objects to every pane closing"

[[actions]]
id = "noop"
title = "E2E Guards Noop"
menu = "pane"
command = ["bin/noop"]

[[guards]]
id = "dirty"
on = "pane.close"
command = ["bin/dirty"]
`;

const DIRTY = `#!/bin/sh
echo "E2E: 2 files not saved"
exit 1
`;

/** The close question's objection as drawn: null unless it has a box in the window. */
const objectionOnScreen = (page) =>
  page.evaluate((selector) => {
    const item = document.querySelector(selector);
    const box = item?.getBoundingClientRect();
    if (!item || !box || box.width < 40 || box.height < 8) return null;
    const inView = box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight;
    return inView ? item.textContent : null;
  }, `[data-close-confirm-objection="${PLUGIN}:dirty"]`);

const dialogShown = (page) =>
  page.evaluate(() => document.querySelector('[data-testid="close-confirm"]') !== null);

const paneIds = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.pane-layout-item[data-pane-id]')].map(
      (el) => el.dataset.paneId,
    ),
  );

describeE2E("Scenario: the app's close asks plugins' guards", {}, (ctx) => {
  let pluginDir = null;

  beforeEach(() => {
    pluginDir = writePluginDir(MANIFEST, { noop: '#!/bin/sh\n', dirty: DIRTY });
  }, ctx.hookTimeout);
  afterEach(() => {
    try {
      pluginCli('remove', PLUGIN, '--purge');
    } catch {
      // Never installed: the test failed before.
    }
    tmuxRunAsOperator('set-option -gu @tmuxy-plugins');
    tmuxRunAsOperator('set-option -gu @tmuxy-plugins-rev');
    fs.rmSync(pluginDir, { recursive: true, force: true });
  }, ctx.hookTimeout);

  test("a guard's objection is in the ✕'s question → Escape keeps the pane → ✕ and Enter close it", async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    await splitPaneKeyboard(page, 'horizontal');
    await waitForPaneCount(page, 2);
    await waitForShellPrompt(page);
    const closing = await page.evaluate(() => window.app?.view().activePaneId);

    expect(pluginCli('install', '--path', pluginDir, '--yes')).toContain(`linked ${PLUGIN}`);
    await waitForCondition(
      page,
      async () => (await knownActions(page)).includes(`${PLUGIN}:noop`),
      10000,
      async () => `the page to read the inventory; it knows ${await knownActions(page)}`,
    );

    // The ✕ asks the guard, and the question names its objection.
    await page.click(`[data-pane-id="${closing}"] .pane-header-close`);
    let text = null;
    await waitForCondition(
      page,
      async () => (text = await objectionOnScreen(page)) !== null,
      15000,
      "the close question to name the guard's objection",
    );
    expect(text).toBe(`E2E: 2 files not saved [${PLUGIN}:dirty]`);
    expect(await paneIds(page)).toContain(closing);

    // Escape keeps the pane.
    await page.keyboard.press('Escape');
    await waitForCondition(
      page,
      async () => !(await dialogShown(page)),
      5000,
      'Escape to dismiss the question',
    );
    expect(await paneIds(page)).toHaveLength(2);

    // Asked again, Enter closes it.
    await page.click(`[data-pane-id="${closing}"] .pane-header-close`);
    await waitForCondition(
      page,
      async () => (await objectionOnScreen(page)) !== null,
      15000,
      'the ✕ to ask the guard again',
    );
    await page.keyboard.press('Enter');
    await waitForPaneCount(page, 1);
    expect(await paneIds(page)).not.toContain(closing);
    expect(await dialogShown(page)).toBe(false);
  }, 120000);
});
