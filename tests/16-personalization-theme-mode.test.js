/**
 * Theme mode E2E Tests
 *
 * Auto, the default mode: a theme's own `--theme-default-mode`, and the
 * operating system's dark/light setting for a theme that declares none.
 */

const fs = require('fs');
const path = require('path');
const { describeE2E, openSession, waitForCondition, clickMenuItem } = require('./helpers');
const { painted, themeMenuItems } = require('./helpers/theme-menu');
const {
  CONFIG_URL,
  CONFIG_DIR,
  DATA_DIR,
  startConfigServer,
  unsetConfigVariable,
} = require('./helpers/config-server');

/** Whether a computed colour (`rgb(…)` or `color(srgb …)`) is a light one. */
const isLight = (color) => {
  const [r, g, b] = color.match(/[\d.]+/g).map(Number);
  const full = color.startsWith('color(') ? 1 : 255;
  return (r + g + b) / (3 * full) > 0.5;
};

describeE2E('Scenario 31h: the theme mode Auto', {}, (ctx) => {
  let stopServer = () => {};

  afterEach(async () => {
    await stopServer();
    stopServer = () => {};
    unsetConfigVariable();
  }, ctx.hookTimeout);

  // The OS is emulated light throughout: what Auto draws on a theme that
  // declares a default does not come from it.
  test("Auto draws a theme's default mode whatever the OS prefers, and follows the OS for a theme with none", async () => {
    unsetConfigVariable();
    stopServer = await startConfigServer();
    ctx.session.runAsOperator('set-option -gu @tmuxy-theme-mode');
    const themes = path.join(CONFIG_DIR, 'themes');
    fs.mkdirSync(themes);
    const nord = fs.readFileSync(path.join(DATA_DIR, 'themes', 'nord.css'), 'utf8');
    const plain = nord.replace('--theme-default-mode: dark;', '');
    expect(plain).not.toBe(nord);
    fs.writeFileSync(path.join(themes, 'e2e-plain.css'), plain);

    const page = ctx.page;
    // The theme's own terminal colour, and a pane actually painted that light
    // or dark (its background may still be easing towards the colour).
    const drawnAs = async (expected, what) =>
      waitForCondition(
        page,
        async () => {
          const now = await painted(page);
          return (
            now.termBackground === expected.termBackground &&
            isLight(now.paneBackground) === isLight(expected.paneBackground)
          );
        },
        10000,
        async () => `${what}; the page shows ${JSON.stringify(await painted(page))}`,
      );
    try {
      await page.emulateMedia({ colorScheme: 'light' });
      await openSession(page, ctx.session.name, CONFIG_URL);
      await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
      await clickMenuItem(page, ['View', 'Theme', 'Nord']);
      await clickMenuItem(page, ['View', 'Theme', 'Dark Mode']);
      await waitForCondition(
        page,
        async () => (await painted(page)).themeHref?.includes('/themes/nord.css'),
        10000,
        'Nord to be applied',
      );
      const dark = await painted(page);
      expect(isLight(dark.paneBackground)).toBe(false);
      await clickMenuItem(page, ['View', 'Theme', 'Light Mode']);
      await waitForCondition(
        page,
        async () => {
          const now = await painted(page);
          return now.termBackground !== dark.termBackground && isLight(now.paneBackground);
        },
        10000,
        'Light Mode to repaint the pane',
      );
      const light = await painted(page);

      await clickMenuItem(page, ['View', 'Theme', 'Auto']);
      await drawnAs(dark, "Auto to draw Nord's default, dark, on a light OS");
      // Before the server has answered too: the shipped list says the same.
      await page.reload();
      await page.waitForSelector('.pane-layout-item.pane-active', { timeout: 15000 });
      await drawnAs(dark, 'Auto to still be dark after a reload');

      await waitForCondition(
        page,
        async () => (await themeMenuItems(page)).some((item) => item.text.includes('E2e Plain')),
        10000,
        'the theme menu to list the copied theme',
      );
      await clickMenuItem(page, ['View', 'Theme', 'E2e Plain']);
      await drawnAs(light, 'a theme with no default to follow the light OS');
      await page.emulateMedia({ colorScheme: 'dark' });
      await drawnAs(dark, 'it to follow the OS going dark');
    } finally {
      await page.emulateMedia({ colorScheme: null });
      // Global options outlive the test on the shared server.
      ctx.session.runAsOperator('set-option -gu @tmuxy-theme');
      ctx.session.runAsOperator('set-option -gu @tmuxy-theme-mode');
    }
  }, 120000);
});
