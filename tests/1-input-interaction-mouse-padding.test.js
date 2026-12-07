/**
 * Input & Interaction E2E Tests (a theme that pads its panes)
 *
 * Charmmy sets `--pane-padding`: the window gives up cells for the room, and
 * each pane's text sits centred in its card. A click must still reach tmux at
 * the cell under the pointer, in a pane whose text is moved in from its edges;
 * a divider dragged must stay under the pointer, though a column there is not
 * a cell wide; and a page load tells tmux its size once, padding included.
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
const {
  getCellSize,
  splitPaneKeyboard,
  navigatePaneKeyboard,
  waitForPaneCount,
} = require('./helpers/layout-helpers');
const { openSession } = require('./helpers/e2e-context');
const { tmuxWindow } = require('./helpers/tmux-read');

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

/**
 * A divider's centre along the axis it is dragged on, and across it: the
 * bottom row's column divider (the lowest), or the row divider. Found by
 * where it is, since a divider's test id is its place in a sort that changes
 * as it passes another.
 */
async function dividerCentre(page, kind) {
  return page.evaluate((which) => {
    const boxes = [...document.querySelectorAll('.resize-divider')]
      .filter((d) => d.style.cursor === (which === 'column' ? 'ew-resize' : 'ns-resize'))
      .map((d) => d.getBoundingClientRect())
      .sort((a, b) => b.top - a.top);
    const r = boxes[0];
    const vertical = which === 'column';
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return { along: vertical ? x : y, across: vertical ? y : x, vertical };
  }, kind);
}

/** Two frames: whatever the last pointer move changed is on screen. */
const painted2 = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/**
 * Drag the `kind` divider by each of `offsets` px in turn, without letting
 * go. At each, the drawn divider comes to within half a column (or row) of
 * the pointer, where the layout has one; then, the pointer put on the
 * divider, the divider stays under it, within 2px.
 */
async function dragKeepsDividerUnderPointer(page, kind, offsets, cellPx) {
  const start = await dividerCentre(page, kind);
  const at = (along) =>
    start.vertical ? { x: along, y: start.across } : { x: start.across, y: along };
  await page.mouse.move(at(start.along).x, at(start.along).y);
  await page.mouse.down();
  try {
    for (const offset of offsets) {
      const pointer = start.along + offset;
      await page.mouse.move(at(pointer).x, at(pointer).y, { steps: 4 });
      const drawn = await waitForCondition(
        page,
        async () => {
          const now = await dividerCentre(page, kind);
          return Math.abs(now.along - pointer) <= cellPx / 2 + 1.5 ? now : null;
        },
        5000,
        async () =>
          `the ${kind} divider drawn near the pointer at ${pointer}: it is at ${
            (await dividerCentre(page, kind)).along
          }`,
      );
      await page.mouse.move(at(drawn.along).x, at(drawn.along).y);
      await painted2(page);
      const held = await dividerCentre(page, kind);
      expect({ offset, off: Math.abs(held.along - drawn.along) <= 2 }).toEqual({
        offset,
        off: true,
      });
    }
  } finally {
    await page.mouse.up();
  }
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

  // Four panes across the top and two across the bottom: the bottom row's
  // cards share the spare room in proportion to their cells, so a column
  // there is wider than a cell. Counted in plain cells, the divider fell
  // behind the pointer the further it went; and where it lined up with a
  // top-row divider the cards jumped.
  test('a divider dragged in a padded theme stays under the pointer, in nested splits too', async () => {
    await ctx.setupPage();
    await pickTheme(ctx.page, 'Charmmy', 'charmmy');
    await splitPaneKeyboard(ctx.page, 'horizontal');
    await waitForPaneCount(ctx.page, 2);
    await splitPaneKeyboard(ctx.page, 'vertical');
    await waitForPaneCount(ctx.page, 3);
    await navigatePaneKeyboard(ctx.page, 'up');
    for (const count of [4, 5, 6]) {
      await splitPaneKeyboard(ctx.page, 'vertical');
      await waitForPaneCount(ctx.page, count);
    }
    // Three column dividers in the top row, one in the bottom, one row divider.
    await waitForCondition(
      ctx.page,
      () =>
        ctx.page.evaluate(() => {
          const cursors = [...document.querySelectorAll('.resize-divider')].map(
            (d) => d.style.cursor,
          );
          return (
            cursors.filter((c) => c === 'ew-resize').length === 4 &&
            cursors.filter((c) => c === 'ns-resize').length === 1
          );
        }),
      10000,
      'four column dividers and one row divider',
    );
    const { charWidth, charHeight } = await getCellSize(ctx.page);

    await dragKeepsDividerUnderPointer(
      ctx.page,
      'column',
      [12 * charWidth, 30 * charWidth + 3, -20 * charWidth - 2],
      charWidth,
    );
    await dragKeepsDividerUnderPointer(
      ctx.page,
      'row',
      [3 * charHeight, -4 * charHeight + 2],
      charHeight,
    );
  }, 180000);

  // The first state came before the theme's sheet was in: the window was
  // asked for the size without the padding, then for the one with it, and
  // tmux resized twice. Every size the backend hears, the first fetch's too,
  // resizes the session.
  test('a page load in a padded theme tells tmux its size once', async () => {
    await ctx.setupPage();
    await pickTheme(ctx.page, 'Charmmy', 'charmmy');

    const told = [];
    const listen = (request) => {
      if (request.method() !== 'POST' || !new URL(request.url()).pathname.endsWith('/commands')) {
        return;
      }
      let body;
      try {
        body = JSON.parse(request.postData() ?? '');
      } catch {
        return;
      }
      const sized = body?.args?.cols > 0 && body.args.rows > 0;
      if ((body?.cmd === 'get_initial_state' && sized) || body?.cmd === 'set_client_size') {
        told.push(`${body.cmd} ${body.args.cols}x${body.args.rows}`);
      }
    };
    ctx.page.on('request', listen);
    try {
      await openSession(ctx.page, ctx.session.name);
      const tab = await ctx.page.evaluate(() => window.app.view().activeTabId);
      // Drawn padded, and tmux's window at the width it was last told.
      await waitForCondition(
        ctx.page,
        async () => {
          if (told.length === 0) return false;
          const room = await textInCard(ctx.page);
          if (!(room.left > room.cellW / 2 + 4)) return false;
          const cols = Number(/ (\d+)x/.exec(told[told.length - 1])[1]);
          return tmuxWindow(tab).width === cols;
        },
        15000,
        () => `the load drawn padded at the size it told tmux: ${JSON.stringify(told)}`,
      );
      await ctx.page.evaluate(() => window.app.caughtUp());
      expect(told).toHaveLength(1);
    } finally {
      ctx.page.off('request', listen);
    }
  }, 180000);
});
