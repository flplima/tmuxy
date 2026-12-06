/** What the Theme menu offers, and what the theme in use draws. */

const { waitForCondition } = require('./browser');
const { clickMenuItem, noMenuOpen } = require('./menus');

/** The `--term-background` the page resolves, and the colour the active pane is painted. */
const painted = (page) =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const pane = document.querySelector('.pane-layout-item.pane-active');
    return {
      termBackground: root.getPropertyValue('--term-background').trim(),
      appOpacity: root.getPropertyValue('--app-opacity').trim(),
      paneBackground: pane ? getComputedStyle(pane).backgroundColor : null,
      themeHref: document.getElementById('tmuxy-theme')?.getAttribute('href') ?? null,
    };
  });

/** The theme submenu's items, with whether each one can be picked; closed again after. */
async function themeMenuItems(page) {
  await clickMenuItem(page, ['View', 'Theme']);
  await page.locator('[role^="menuitem"]', { hasText: 'Dark Mode' }).waitFor({ timeout: 5000 });
  const items = await page.evaluate(() =>
    [...document.querySelectorAll('[role^="menuitem"]')].map((el) => ({
      text: el.textContent.trim(),
      disabled: el.getAttribute('aria-disabled') === 'true',
    })),
  );
  // One Escape per level: Theme, View, the app menu.
  for (let level = 0; level < 3; level++) await page.keyboard.press('Escape');
  await waitForCondition(page, () => noMenuOpen(page), 5000, 'the menu to close');
  return items;
}

module.exports = { painted, themeMenuItems };
