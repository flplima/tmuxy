/**
 * A plugin's `[[layouts]]`: the fixture plugin's module keeps the focused
 * pane beside a column of the others, asked for with `tmuxy tab layout` typed
 * in a pane. A build of it that is not a module leaves the tab as it is, in
 * use, and says why in the plugin's log.
 *
 * And the plugin's menu items: checked and greyed out by what it keeps on the
 * tab (`tmuxy tab state`) and by the tab's layout.
 *
 * The plugin is linked from a scratch copy, so the test can break it; the
 * inventory is a global option on the suite's socket, put back at the end.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  waitForShellPrompt,
  splitPaneKeyboard,
  waitForPaneCount,
  waitForCondition,
  waitForLayoutSettled,
  typeInTerminal,
  clickMenuItem,
  pressEnter,
  tmuxRunAsOperator,
  TMUXY_CLI,
} = require('./helpers');
const { tmuxyCliAsync } = require('./helpers/cli');
const { menuItems } = require('./helpers/menus');
const { pluginCli, pluginStateDir } = require('./helpers/plugins');

const PLUGIN = 'e2e-layout';
const FIXTURE = path.join(__dirname, 'fixtures/plugins', PLUGIN);

// Two pane menu actions that read the tab: one checked by what the plugin
// keeps on it, one greyed out while the tab has the plugin's layout.
const TOGGLE = `
[[actions]]
id = "toggle"
title = "E2E Column"
menu = "pane"
surface = "popup"
checked = { state = "column", is = "on" }
command = ["bin/toggle"]

[[actions]]
id = "arrange"
title = "E2E Arrange"
menu = "pane"
disabled = { layout = "main-column" }
command = ["bin/toggle"]
`;

const TOGGLE_COMMAND = `#!/bin/sh
set -e
tmuxy='${TMUXY_CLI}'
if [ "$("$tmuxy" tab state -t "$TMUXY_TARGET_PANE" ${PLUGIN}.column)" = on ]; then
  "$tmuxy" tab layout -t "$TMUXY_TARGET_PANE" off
  "$tmuxy" tab state -t "$TMUXY_TARGET_PANE" ${PLUGIN}.column --unset
else
  "$tmuxy" tab layout -t "$TMUXY_TARGET_PANE" ${PLUGIN}.main-column
  "$tmuxy" tab state -t "$TMUXY_TARGET_PANE" ${PLUGIN}.column on
fi
`;

/** The panes as drawn: each one's box, and whether it has the focus. */
const drawn = (page) =>
  page.evaluate(() => {
    const active = window.app?.view().activePaneId;
    return [...document.querySelectorAll('.pane-layout-item[data-pane-id]')].map((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return {
        id: el.dataset.paneId,
        opacity: Number(getComputedStyle(el.querySelector('.pane-wrapper')).opacity),
        active: el.dataset.paneId === active,
        left,
        top,
        width,
        height,
      };
    });
  });

/** The focused pane when it is drawn left of every other, each of those over or under the next. */
const mainPane = (panes) => {
  const main = panes.find((p) => p.active);
  const column = panes.filter((p) => p !== main);
  const beside = column.every((p) => p.left > (main?.left ?? Infinity) + main.width / 2);
  const oneColumn = new Set(column.map((p) => Math.round(p.left))).size === 1;
  return main && beside && oneColumn && main.width > column[0].width ? main.id : null;
};

describeE2E("Scenario: a tab arranged by a plugin's layout", {}, (ctx) => {
  let pluginDir = null;

  beforeEach(() => {
    pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-e2e-plugin-'));
    fs.cpSync(FIXTURE, pluginDir, { recursive: true });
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

  test('tmuxy tab layout asks for it → the focused pane is drawn beside a column of the others → a click on one of those trades their places → one dragged over the other in the column → a broken build leaves the tab in use and its log says why', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    for (const count of [2, 3]) {
      await splitPaneKeyboard(page, 'horizontal');
      await waitForPaneCount(page, count);
      await waitForShellPrompt(page);
    }
    expect(mainPane(await drawn(page))).toBeNull();
    const mainIs = (id, what) =>
      waitForCondition(
        page,
        async () => mainPane(await drawn(page)) === id,
        15000,
        async () => `${what} (${JSON.stringify(await drawn(page))})`,
      );
    const focused = async () => (await drawn(page)).find((p) => p.active).id;

    expect(pluginCli('install', '--path', pluginDir, '--yes')).toContain(`linked ${PLUGIN}`);
    const first = await focused();
    await typeInTerminal(page, `${TMUXY_CLI} tab layout ${PLUGIN}.main-column`);
    await pressEnter(page);
    await mainIs(first, 'the focused pane beside a column of the others');

    const second = (await drawn(page)).find((p) => !p.active).id;
    await page.click(`.pane-layout-item[data-pane-id="${second}"] .terminal-content`);
    await mainIs(second, 'the pane clicked in the column as the main one');

    // Its column is drawn fainter, and one of its panes dragged onto the top
    // of the other goes over it, the main one still the main one.
    const column = async () =>
      (await drawn(page)).filter((p) => !p.active).sort((a, b) => a.top - b.top);
    await waitForCondition(
      page,
      async () => (await column()).every((p) => p.opacity === 0.8),
      5000,
      async () => `the column drawn fainter (${JSON.stringify(await drawn(page))})`,
    );
    await waitForLayoutSettled(page);
    const [upper, lower] = await column();
    const head = await page
      .locator(`[data-pane-id="${lower.id}"] .pane-header`)
      .first()
      .boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    await waitForCondition(
      page,
      async () => {
        await page.mouse.move(upper.left + 60, upper.top + 20, { steps: 4 });
        return page.evaluate(() => document.querySelector('.pane-drop-line') !== null);
      },
      10000,
      'the line over the upper pane',
    );
    await page.mouse.up();
    await waitForCondition(
      page,
      async () => (await column())[0].id === lower.id,
      15000,
      async () => `the dragged pane over the other (${JSON.stringify(await drawn(page))})`,
    );
    await mainIs(second, 'the main pane, which the drag left');

    // A build that is no module, read when the plugin is linked again.
    fs.writeFileSync(path.join(pluginDir, 'main-column.wasm'), 'not a module');
    pluginCli('install', '--path', pluginDir, '--yes');
    const log = path.join(pluginStateDir(PLUGIN), 'log');
    await waitForCondition(
      page,
      async () => fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('is off until'),
      15000,
      "the plugin's log to say its layout is off",
    );
    await page.click(`.pane-layout-item[data-pane-id="${first}"] .terminal-content`);
    await waitForCondition(
      page,
      async () => (await focused()) === first,
      10000,
      'a click to focus a pane of the tab the layout left',
    );
    await typeInTerminal(page, 'echo still-$((40 + 2))');
    await pressEnter(page);
    await waitForCondition(
      page,
      () =>
        page.evaluate(
          (id) =>
            document
              .querySelector(`.pane-layout-item[data-pane-id="${id}"] .terminal-content`)
              ?.textContent.includes('still-42') ?? false,
          first,
        ),
      10000,
      'the shell to answer in it',
    );
    expect(mainPane(await drawn(page))).toBeNull();
  }, 120000);

  test("agents spawned with --place go where the plugin's layout puts them, the caller still in focus → a layout no plugin has opens nothing", async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    expect(pluginCli('install', '--path', pluginDir, '--yes')).toContain(`linked ${PLUGIN}`);
    const caller = await page.evaluate(() => window.app?.view().activePaneId);
    const spawn = (place) =>
      tmuxyCliAsync(['agent', 'spawn', '--agent', 'cmd', '--place', place, '--', 'sleep', '600'], {
        TMUX_PANE: caller,
      });
    const refused = await spawn(`${PLUGIN}.spiral`);
    expect(refused.code).toBe(3);
    expect(refused.stderr).toContain('has no layout "spiral"');
    for (const count of [2, 3]) {
      const spawned = await spawn(`${PLUGIN}.main-column`);
      expect(spawned.code).toBe(0);
      await waitForPaneCount(page, count);
    }
    await waitForCondition(
      page,
      async () => mainPane(await drawn(page)) === caller,
      15000,
      async () => `the caller beside a column of its agents (${JSON.stringify(await drawn(page))})`,
    );
  }, 120000);

  test("a plugin's menu item turns its layout on for the tab → the item is checked and the other greyed out → a new tab has neither → picked again, both are as they were", async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    for (const count of [2, 3]) {
      await splitPaneKeyboard(page, 'horizontal');
      await waitForPaneCount(page, count);
      await waitForShellPrompt(page);
    }
    fs.appendFileSync(path.join(pluginDir, 'tmuxy-plugin.toml'), TOGGLE);
    fs.mkdirSync(path.join(pluginDir, 'bin'));
    fs.writeFileSync(path.join(pluginDir, 'bin/toggle'), TOGGLE_COMMAND, { mode: 0o755 });
    expect(pluginCli('install', '--path', pluginDir, '--yes')).toContain(`linked ${PLUGIN}`);

    let shown = null;
    const itemsAre = (checked, disabled, what) =>
      waitForCondition(
        page,
        async () => {
          shown = await menuItems(page, ['Pane', 'Plugins']);
          const item = (text) => shown?.find((i) => i.text.includes(text));
          return (
            item('E2E Column')?.checked === checked && item('E2E Arrange')?.disabled === disabled
          );
        },
        20000,
        () => `${what} (${JSON.stringify(shown)})`,
      );
    await itemsAre(false, false, 'both items plain before the layout');

    await clickMenuItem(page, ['Pane', 'Plugins', 'E2E Column']);
    await waitForCondition(
      page,
      async () => mainPane(await drawn(page)) !== null,
      15000,
      async () => `the tab in the plugin's layout (${JSON.stringify(await drawn(page))})`,
    );
    await itemsAre(true, true, 'the item checked, the other greyed out');

    await clickMenuItem(page, ['Tab', 'New Tab']);
    await waitForPaneCount(page, 1);
    await itemsAre(false, false, 'both items plain in a new tab');
    await clickMenuItem(page, ['Tab', 'Previous Tab']);
    await waitForPaneCount(page, 3);
    await itemsAre(true, true, 'the first tab as it was left');

    await clickMenuItem(page, ['Pane', 'Plugins', 'E2E Column']);
    await itemsAre(false, false, 'both items plain with the layout off');
    expect(mainPane(await drawn(page))).toBeNull();
  }, 120000);
});
