/**
 * The menus as areas (docs/CUSTOMIZATION.md): a `ui.toml` in the config dir
 * hides an entry, adds a submenu of the user's with an entry that runs an
 * action, and is read live; removing it brings the defaults back. Then the
 * app's own View > Customize Menus hides an entry through the state layer,
 * and Reset Menus forgets it. A server with scratch config, data and state
 * dirs of its own is what makes the files safe to write. Last, `tmuxy ui run`
 * typed in a pane runs its action in the app without an error.
 */

const fs = require('fs');
const path = require('path');
const {
  describeE2E,
  openSession,
  waitForCondition,
  noMenuOpen,
  waitUntil,
  settled,
  typeInTerminal,
  pressEnter,
} = require('./helpers');
const { TMUXY_CLI } = require('./helpers/cli');
const {
  CONFIG_URL,
  CONFIG_DIR,
  startConfigServer,
  unsetConfigVariable,
} = require('./helpers/config-server');

const UI_TOML = `
[areas."menu.app"]
hide = ["core.menu.debug"]
add = [{ id = "user.tools", first = true }]

[items."user.tools"]
kind = "submenu"
title = "E2E Tools"
items = ["user.overview"]

[items."user.overview"]
kind = "action"
title = "E2E Show All Tabs"
action = "core.overview.toggle"
`;

/**
 * The on-screen box of the entry labelled exactly `label`, the menu opened
 * last searched first (a submenu can repeat a label of the menu under it), or null.
 */
/**
 * Where the entry `label` is, in the open menu `depth` levels down (0 is the
 * menu itself, 1 its open submenu). Without a depth, the deepest menu that
 * has it. Null while that menu is not open or the entry is off screen.
 */
const entryBox = (page, label, depth = null) =>
  page.evaluate(
    ({ text, level }) => {
      const open = [...document.querySelectorAll('[role="menu"]')];
      const menus = level === null ? open.reverse() : open.slice(level, level + 1);
      const item = menus
        .flatMap((menu) => [...menu.querySelectorAll('[role^="menuitem"]')])
        .find((el) => {
          // The label as read: no submenu arrow, no key hint (both decoration).
          const own = [...el.childNodes].filter(
            (n) =>
              n.nodeType !== 1 ||
              (n.getAttribute('aria-hidden') !== 'true' &&
                !n.classList.contains('menu-keybinding')),
          );
          return (
            own
              .map((n) => n.textContent)
              .join('')
              .trim() === text
          );
        });
      if (!item) return null;
      const r = item.getBoundingClientRect();
      const onScreen = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
      return onScreen ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
    },
    { text: label, level: depth },
  );

/**
 * Click down a path of entries from the open menu: each label is looked for
 * in the submenu the click before it opened, never in a menu above it, where
 * an entry of the same name (Debug, under Hide and in the app menu) may sit.
 */
async function clickPath(page, labels) {
  for (const [depth, label] of labels.entries()) {
    let box = null;
    await waitForCondition(
      page,
      async () => (box = await entryBox(page, label, depth)) !== null,
      5000,
      `the entry "${label}" to be on screen, ${depth} submenus down`,
    );
    await page.mouse.click(box.x, box.y);
  }
}

/** Open the app menu with the mouse; the labels of its top level. */
async function openAppMenu(page) {
  await waitForCondition(page, () => noMenuOpen(page), 5000, 'the previous menu to close');
  await page.click('.app-menu-button');
  await waitForCondition(
    page,
    () => page.evaluate(() => !!document.querySelector('[role="menu"] [role^="menuitem"]')),
    5000,
    'the app menu to open',
  );
}

async function closeMenus(page) {
  for (let level = 0; level < 5 && !(await noMenuOpen(page)); level++) {
    await page.keyboard.press('Escape');
  }
  await waitForCondition(page, () => noMenuOpen(page), 5000, 'the menus to close');
}

/** Whether the app menu's top level shows `label`, read with the menu open, then closed. */
async function appMenuShows(page, label) {
  await openAppMenu(page);
  const shown = (await entryBox(page, label)) !== null;
  await closeMenus(page);
  return shown;
}

const overviewOpen = (page) =>
  page.evaluate(() => {
    const o = document.querySelector('[data-testid="tab-overview"]');
    if (!o) return false;
    const r = o.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

describeE2E('Scenario 31b: the menus from ui.toml and from the app', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  test('ui.toml hides an entry and adds one that runs, live; the app hides one and resets', async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    const page = ctx.page;
    await openSession(page, ctx.session.name, CONFIG_URL);
    await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
    await waitUntil(() => appMenuShows(page, 'Debug'), {
      what: 'the app menu to show Debug',
      deadline: 15000,
    });

    // Saved, the file is read and pushed: Debug goes, the user's submenu comes.
    const file = path.join(CONFIG_DIR, 'ui.toml');
    fs.writeFileSync(file, UI_TOML);
    await waitForCondition(
      page,
      async () => !(await appMenuShows(page, 'Debug')),
      15000,
      'the app menu to drop Debug after ui.toml was saved',
    );
    await openAppMenu(page);
    await waitUntil(() => entryBox(page, 'E2E Tools'), { what: 'E2E Tools in the app menu' });
    await clickPath(page, ['E2E Tools', 'E2E Show All Tabs']);
    await waitForCondition(page, () => overviewOpen(page), 10000, 'the overview to open');
    await page.keyboard.press('Escape');
    await waitForCondition(
      page,
      async () => !(await overviewOpen(page)),
      10000,
      'the overview to close',
    );

    // Removed with the menu open, its focused first entry the user's submenu:
    // the defaults come back under it, and one Escape still closes it.
    await openAppMenu(page);
    await waitUntil(() => entryBox(page, 'E2E Tools'), { what: 'E2E Tools in the open menu' });
    fs.rmSync(file);
    await waitUntil(() => entryBox(page, 'Debug'), {
      what: 'Debug back in the open menu once ui.toml was removed',
      deadline: 15000,
    });
    await page.keyboard.press('Escape');
    await waitForCondition(page, () => noMenuOpen(page), 5000, 'one Escape to close the menu');
    const toolsShown = await settled(() => appMenuShows(page, 'E2E Tools'), {
      what: 'whether the app menu shows E2E Tools',
    });
    expect(toolsShown).toBe(false);

    // From the app: View > Customize Menus > Hide > App Menu > Debug.
    await openAppMenu(page);
    await clickPath(page, [
      'View',
      'Customize Menus',
      'Hide',
      'App Menu',
      'Debug',
      'The Whole “Debug” Submenu',
    ]);
    await closeMenus(page);
    await waitForCondition(
      page,
      async () => !(await appMenuShows(page, 'Debug')),
      10000,
      'Debug to be hidden from the app',
    );

    // Reset Menus forgets it.
    await openAppMenu(page);
    await clickPath(page, ['View', 'Customize Menus', 'Reset Menus']);
    await closeMenus(page);
    await waitForCondition(
      page,
      () => appMenuShows(page, 'Debug'),
      10000,
      'Debug to come back after Reset Menus',
    );
  });

  test('tmuxy ui run in a pane opens the palette, and no error is raised', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    await typeInTerminal(page, `${TMUXY_CLI} ui run core.palette.open`);
    await pressEnter(page);
    await waitUntil(
      () =>
        page.evaluate(() => {
          const r = document
            .querySelector('[data-testid="command-palette"]')
            ?.getBoundingClientRect();
          return Boolean(r && r.width > 0 && r.height > 0);
        }),
      { what: 'the palette to open', deadline: 15000 },
    );
    // The app clears the request it ran; tmux answers that clear with an error
    // or a success, so once the option is empty any error is on screen.
    const request = () =>
      String(
        ctx.session.runCommand(`show-options -qv -t '=${ctx.session.name}:' @tmuxy-focus-request`),
      ).trim();
    await waitUntil(() => request() === '', {
      what: 'the app to clear the request it ran',
      deadline: 15000,
    });
    const errors = await settled(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll('[data-testid="snackbar-item"][role="alert"]')]
            .filter((el) => el.getBoundingClientRect().height > 0)
            .map((el) => el.textContent),
        ),
      { what: 'the error toasts on screen', stableFor: 1000 },
    );
    expect(errors).toEqual([]);
    await page.keyboard.press('Escape');
  });
});
