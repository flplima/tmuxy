/**
 * A theme that pads its panes, on a phone (390px): the window keeps its 80
 * columns (and portrait row count) and the cell is cut narrower for the
 * padding, so the text keeps the theme's room inside its card, as on a
 * desktop; and the side pane's text keeps it from the view's edges. With no
 * padding there, charmmy's prompt sat on its card's 2px ring, and the side
 * pane's first row on the tab bar's line.
 */

const { PHONE, phoneContext, boxOf, waitForPhoneGrid, tapText } = require('./helpers/phone');
const { describeE2E, waitForCondition } = require('./helpers');
const { painted } = require('./helpers/theme-menu');
const { tmuxWindow } = require('./helpers/tmux-read');

/** The menu's title, and whether it shows the way back (a submenu's page). */
const menuPage = (page) =>
  page.evaluate(() => ({
    view: document.querySelector('[data-testid="phone-bottom"]')?.dataset.view ?? null,
    title: document.querySelector('.phone-menu-title')?.textContent ?? null,
  }));

/** Pick a theme the way a finger does: the Menu tab, its top page, View, Theme, its name. */
async function pickThemeOnPhone(page, label, file) {
  await tapText(page, '.phone-tab', 'Menu');
  await waitForCondition(
    page,
    async () => (await menuPage(page)).view === 'menu',
    10000,
    'the menu in front',
  );
  // Back to the top page from a submenu's.
  for (let i = 0; i < 3 && (await menuPage(page)).title !== 'Menu'; i++) {
    const back = await boxOf(page, '.phone-menu-back');
    await page.touchscreen.tap(back.left + back.width / 2, back.top + back.height / 2);
    await waitForCondition(
      page,
      async () => (await menuPage(page)).title !== null,
      5000,
      'the menu page after the way back',
    );
  }
  for (const row of ['View', 'Theme', label]) {
    await waitForCondition(
      page,
      () =>
        page.evaluate(
          (t) =>
            [...document.querySelectorAll('.phone-menu-page .phone-menu-row')].some(
              (r) => r.textContent.trim() === t,
            ),
          row,
        ),
      10000,
      `the menu row ${row}`,
    );
    await tapText(page, '.phone-menu-row', row);
  }
  await waitForCondition(
    page,
    async () => (await painted(page)).themeHref?.includes(`/themes/${file}.css`),
    10000,
    `${label} to be applied`,
  );
}

/** The room between a box and the text grid drawn in it, in px, on each side. */
const roomIn = (page, frameSel, gridSel) =>
  page.evaluate(
    ([f, g]) => {
      const frame = document.querySelector(f);
      const grid = frame?.querySelector(g);
      if (!frame || !grid) return null;
      const box = frame.getBoundingClientRect();
      const text = grid.getBoundingClientRect();
      const header = frame.querySelector('.pane-header')?.getBoundingClientRect();
      return {
        left: text.left - box.left,
        right: box.right - text.right,
        top: text.top - (header ? header.bottom : box.top),
        bottom: box.bottom - text.bottom,
        onScreen: text.left >= 0 && text.right <= window.innerWidth,
      };
    },
    [frameSel, gridSel],
  );

describeE2E(
  'Phone width (390px) with a touchscreen: a theme that pads its panes',
  { context: phoneContext(PHONE) },
  (ctx) => {
    afterEach(async () => {
      if (ctx.page) await pickThemeOnPhone(ctx.page, 'Default', 'default');
    }, ctx.hookTimeout);

    test('in charmmy the pane keeps its 80 columns and its text the theme room inside the card, and the side pane its text off the view edges', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);
      const tab = await ctx.page.evaluate(() => window.app.view().activeTabId);
      await pickThemeOnPhone(ctx.page, 'Charmmy', 'charmmy');
      // 1. The card's text: 8px and more from the card on every side, the
      //    grid on screen, and tmux's window at 80 columns still.
      const card = await waitForCondition(
        ctx.page,
        async () => {
          const room = await roomIn(
            ctx.page,
            '.pane-layout-item.pane-active',
            '.pane-scroll-container',
          );
          return room &&
            room.left >= 8 &&
            room.right >= 8 &&
            room.top >= 8 &&
            room.bottom >= 8 &&
            room.onScreen
            ? room
            : null;
        },
        10000,
        async () =>
          `the text padded in its card: ${JSON.stringify(
            await roomIn(ctx.page, '.pane-layout-item.pane-active', '.pane-scroll-container'),
          )}`,
      );
      expect(Math.abs(card.left - card.right)).toBeLessThanOrEqual(1);
      const win = tmuxWindow(tab);
      expect(win.width).toBe(80);
      expect(win.height).toBeGreaterThan(30);

      // 2. The side pane: its text 8px in from the view's edges.
      await tapText(ctx.page, '.phone-tab', 'Side pane');
      await waitForCondition(
        ctx.page,
        async () => {
          const room = await roomIn(ctx.page, '.phone-dock', '.terminal-container');
          return room && room.left >= 8 && room.top >= 8 && room.right >= 8;
        },
        20000,
        async () =>
          `the side pane's text padded: ${JSON.stringify(
            await roomIn(ctx.page, '.phone-dock', '.terminal-container'),
          )}`,
      );
    }, 120000);
  },
);
