/**
 * Input & Interaction E2E Tests (a theme that pads its panes)
 *
 * Charmmy sets `--pane-padding`: the window gives up cells for the room, and
 * each pane's text sits centred in its card. A click must still reach tmux at
 * the cell under the pointer, in a pane whose text is moved in from its edges.
 */

const {
  describeE2E,
  waitForShellPrompt,
  waitForCondition,
  clickMenuItem,
  startMouseCapture,
  stopMouseCapture,
  ensureMouseCaptureStopped,
} = require('./helpers');
const { painted } = require('./helpers/theme-menu');
const { gridOf, clickCell } = require('./helpers/mouse-cells');

/** The active pane's text grid inside its card: the room on each side, in px. */
async function textInCard(page) {
  return page.evaluate(() => {
    const card = document.querySelector('.pane-layout-item.pane-active');
    const box = card.getBoundingClientRect();
    const header = card.querySelector('.pane-header').getBoundingClientRect();
    const text = card.querySelector('.pane-scroll-container').getBoundingClientRect();
    const cellW = parseFloat(
      getComputedStyle(card.querySelector('.terminal-line')).getPropertyValue('--cell-w'),
    );
    return {
      cellW,
      left: text.left - box.left,
      right: box.right - text.right,
      top: text.top - header.bottom,
      bottom: box.bottom - text.bottom,
    };
  });
}

async function pickTheme(page, label, file) {
  await clickMenuItem(page, ['View', 'Theme', label]);
  await waitForCondition(
    page,
    async () => (await painted(page)).themeHref?.includes(`/themes/${file}.css`),
    10000,
    `${label} to be applied`,
  );
}

describeE2E('Scenario 7d: a theme that pads its panes', {}, (ctx) => {
  afterEach(async () => {
    await ensureMouseCaptureStopped(ctx);
    if (ctx.page) await pickTheme(ctx.page, 'Default', 'default');
  }, ctx.hookTimeout);

  test('the text sits centred in each padded card, and a click reaches tmux at the cell under the pointer', async () => {
    await ctx.setupTwoPanes('vertical');
    await waitForShellPrompt(ctx.page);
    await pickTheme(ctx.page, 'Charmmy', 'charmmy');

    // 1. The padding is there, on every side, and split evenly: more than the
    //    half cell an unpadded pane keeps at each side, and the rows start
    //    below the header, not under it.
    const room = await waitForCondition(
      ctx.page,
      async () => {
        const now = await textInCard(ctx.page);
        const centred =
          Math.abs(now.left - now.right) <= 1 &&
          Math.abs(now.top - now.bottom) <= 1 &&
          now.left > now.cellW / 2 + 4 &&
          now.top >= 4;
        return centred ? now : null;
      },
      10000,
      async () =>
        `the text centred in its padded card: ${JSON.stringify(await textInCard(ctx.page))}`,
    );
    expect(room.top).toBeGreaterThan(0);

    // 2. A click lands on its cell, a cell's right half too, in the active
    //    (right) pane whose text is moved in from the card's edges.
    await startMouseCapture(ctx);
    const pane = await gridOf(ctx.page, '.pane-layout-item.pane-active');
    for (const [col, row, frac] of [
      [0, 0, 0.2],
      [10, 4, 0.8],
      [20, 6, 0.5],
    ]) {
      const press = await clickCell(ctx.page, pane, col, row, frac);
      expect({ at: [col, row, frac], x: press.x, y: press.y }).toEqual({
        at: [col, row, frac],
        x: col + 1,
        y: row + 1,
      });
    }
    await stopMouseCapture(ctx);
  }, 180000);
});
