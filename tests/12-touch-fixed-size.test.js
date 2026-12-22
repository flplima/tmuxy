/**
 * A phone on a session whose size is not the phone's to choose
 * (`@tmuxy-size 80x24` in the config): upright the phone has room for more
 * rows than tmux gives, and the terminal is drawn as tall as the rows there
 * are. tmux's status line and the keys follow the last row, and the bottom
 * sheet takes the rest of the screen. The terminal's box was as tall as the
 * rows the phone asked for, which left a band of nothing between the last
 * pane and the status line.
 */

const fs = require('fs');
const path = require('path');
const { PHONE, phoneContext, waitForPhoneGrid } = require('./helpers/phone');
const { describeE2E, waitForCondition } = require('./helpers');
const { tmuxWindow } = require('./helpers/tmux-read');
const { tmuxEnv } = require('./helpers/tmux-socket');

const FIXED_ROWS = 24;

/** The suite's own `tmuxy.conf`, which the app applies again on every save. */
const confFile = () => path.join(tmuxEnv().XDG_CONFIG_HOME, 'tmuxy', 'tmuxy.conf');

/** Where the page's parts are on screen, top to bottom, and the tab's rows in tmux. */
async function stackOnScreen(page) {
  const seen = await page.evaluate(() => {
    const box = (el) => {
      const { top, bottom, height } = el.getBoundingClientRect();
      return { top, bottom, height };
    };
    const at = (selector) => box(document.querySelector(selector));
    const log = document.querySelector('.phone-pty .pane-active [role="log"]');
    if (!log) return null;
    const { activeTabId, askedRows } = window.app.view();
    return {
      askedRows,
      tab: activeTabId,
      rowHeight: box(log.querySelector('.terminal-line')).height,
      pane: at('.phone-pty .pane-layout-item.pane-active'),
      status: at('.phone-pty .tmux-status-bar'),
      keys: at('.key-row'),
      sheet: at('.phone-lower'),
    };
  });
  return seen && { ...seen, rows: tmuxWindow(seen.tab).height };
}

/**
 * tmux's rows drawn, the status line right under the last one, the keys under
 * it, the sheet to the screen's end.
 */
const closelyStacked = (s) =>
  Math.abs(s.pane.height - s.rows * s.rowHeight) <= 1 &&
  s.status.top >= s.pane.bottom - 1 &&
  s.status.top - s.pane.bottom < s.rowHeight &&
  Math.abs(s.keys.top - s.status.bottom) <= 1 &&
  Math.abs(s.sheet.top - s.keys.bottom) <= 1 &&
  Math.abs(s.sheet.bottom - PHONE.height) <= 1;

describeE2E(
  'Phone width (390px) with a touchscreen: a session with a fixed size',
  { context: phoneContext(PHONE) },
  (ctx) => {
    let conf = '';

    beforeAll(() => {
      conf = fs.readFileSync(confFile(), 'utf8');
    }, ctx.hookTimeout);

    afterEach(() => fs.writeFileSync(confFile(), conf), ctx.hookTimeout);

    test('the terminal ends at the last row tmux gives, with the status line, the keys and the sheet right under it, and grows back when the size is the phone’s again', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);

      let seen = null;
      const stacked = (rowsAre, what) =>
        waitForCondition(
          ctx.page,
          async () => {
            seen = await stackOnScreen(ctx.page);
            return seen !== null && rowsAre(seen) && closelyStacked(seen);
          },
          20000,
          () => `${what} (last: ${JSON.stringify(seen)})`,
        );

      await stacked((s) => s.rows === s.askedRows, 'the rows the phone asked for, closely stacked');
      const own = seen;
      expect(own.rows).toBeGreaterThan(FIXED_ROWS);

      fs.writeFileSync(confFile(), `${conf}\nset -g @tmuxy-size 80x${FIXED_ROWS}\n`);
      await stacked((s) => s.rows === FIXED_ROWS, 'the fixed rows, closely stacked');
      expect(seen.pane.height).toBeLessThan(own.pane.height);
      expect(seen.sheet.height).toBeGreaterThan(own.sheet.height);

      fs.writeFileSync(confFile(), conf);
      // The rows come back before the pane's height settles: wait for both.
      const sameHeight = (s) => Math.abs(s.pane.height - own.pane.height) < 1;
      await stacked(
        (s) => s.rows === own.rows && sameHeight(s),
        "the phone's own rows and height again, closely stacked",
      );
      expect(sameHeight(seen)).toBe(true);
    }, 120000);
  },
);
