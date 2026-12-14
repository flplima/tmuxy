/**
 * Input & Interaction E2E Tests (a theme that pads its panes)
 *
 * Charmmy sets `--pane-padding`: the window gives up cells for the room, and
 * each pane's text sits centred in its card. A click must still reach tmux at
 * the cell under the pointer, in a pane whose text is moved in from its edges;
 * a divider dragged must stay under the pointer, though a column there is not
 * a cell wide; a page load tells tmux its size once, padding included; and a
 * float and the docked terminal keep the same room round their text.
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
  typeInTerminal,
  pressEnter,
  TMUXY_CLI,
  waitForFloatModal,
  openSidebarKeyboard,
} = require('./helpers/layout-helpers');
const { openSession } = require('./helpers/e2e-context');
const { tmuxPanes, tmuxWindow, tmuxWindows } = require('./helpers/tmux-read');

/**
 * The room between a frame's edges and the text grid drawn in it, in px, on
 * each side (the top measured from `below`, a header, when there is one), and
 * the grid's own size; null while either is not drawn.
 */
async function textInFrame(page, frameSel, gridSel, belowSel = null) {
  return page.evaluate(
    ([f, g, b]) => {
      const frame = document.querySelector(f);
      const grid = document.querySelector(g);
      if (!frame || !grid) return null;
      const box = frame.getBoundingClientRect();
      const text = grid.getBoundingClientRect();
      const top = (b && document.querySelector(b)?.getBoundingClientRect().bottom) ?? box.top;
      return {
        left: text.left - box.left,
        right: box.right - text.right,
        top: text.top - top,
        bottom: box.bottom - text.bottom,
        width: text.width,
        height: text.height,
      };
    },
    [frameSel, gridSel, belowSel],
  );
}

const FLOAT_FRAME = '.float-modal .modal-container';
const FLOAT_GRID = '.float-modal .float-content .terminal-container';
const FLOAT_HEADER = '.float-modal .pane-header';
const DOCK_FRAME = '[data-testid="right-sidebar-content"] .sidebar-body';
const DOCK_GRID = '[data-testid="right-sidebar-content"] .sidebar-terminal .terminal-container';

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

  // A float's text sat flush against its frame, and the dock's against the
  // column's edge, while a tiled pane had the theme's room round it. Both
  // keep the cells tmux sized them to: the frame grows by the padding.
  test('a float and the docked terminal keep the theme padding round their text, at the cells tmux has', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    const COLS = 40;
    const ROWS = 8;
    await typeInTerminal(ctx.page, `${TMUXY_CLI} pane float --width ${COLS} --height ${ROWS}`);
    await pressEnter(ctx.page);
    await waitForFloatModal(ctx.page, 20000);

    // 1. Default: no padding, the grid against the frame's 1px line.
    const flush = await waitForCondition(
      ctx.page,
      () => textInFrame(ctx.page, FLOAT_FRAME, FLOAT_GRID, FLOAT_HEADER),
      10000,
      'the float drawn',
    );
    expect(Math.round(flush.left)).toBe(1);
    expect(Math.round(flush.right)).toBe(1);

    // 2. Charmmy: 8px more on every side, the grid the same 40x8 cells, and
    //    tmux's pane still 40 columns wide.
    await pickTheme(ctx.page, 'Charmmy', 'charmmy');
    const padded = await waitForCondition(
      ctx.page,
      async () => {
        const now = await textInFrame(ctx.page, FLOAT_FRAME, FLOAT_GRID, FLOAT_HEADER);
        const cell = await getCellSize(ctx.page);
        return now &&
          now.left >= 9 &&
          Math.abs(now.left - now.right) <= 1 &&
          Math.abs(now.top - now.bottom) <= 1 &&
          Math.abs(now.width - COLS * cell.charWidth) <= 1
          ? now
          : null;
      },
      10000,
      async () =>
        `the float's text padded on every side: ${JSON.stringify(
          await textInFrame(ctx.page, FLOAT_FRAME, FLOAT_GRID, FLOAT_HEADER),
        )}`,
    );
    expect(padded.top).toBeGreaterThanOrEqual(8);
    const floatPane = tmuxPanes(ctx.session.name, { session: true }).find((p) =>
      tmuxWindows(ctx.session.name).some((w) => w.id === p.windowId && w.type === 'float'),
    );
    expect(floatPane?.width).toBe(COLS);
    await ctx.page.keyboard.press('Escape');

    // 3. The dock: its text 8px in from the column's edges, and its pane at
    //    the column's 35 cells.
    await openSidebarKeyboard(ctx.page, 'right');
    const dock = await waitForCondition(
      ctx.page,
      async () => {
        const now = await textInFrame(ctx.page, DOCK_FRAME, DOCK_GRID);
        return now && now.left >= 8 && now.right >= 8 && now.top >= 8 ? now : null;
      },
      20000,
      async () =>
        `the dock's text padded: ${JSON.stringify(await textInFrame(ctx.page, DOCK_FRAME, DOCK_GRID))}`,
    );
    expect(Math.abs(dock.left - dock.right)).toBeLessThanOrEqual(1);
    await waitForCondition(
      ctx.page,
      () => {
        const win = tmuxWindows(ctx.session.name).find((w) => w.type === 'sidebar-right');
        const pane = win && tmuxPanes(win.id).find((p) => p.windowId === win.id);
        return pane?.width === 35;
      },
      10000,
      "the dock's pane at its column's 35 cells",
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
