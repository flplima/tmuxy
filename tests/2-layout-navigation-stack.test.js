/**
 * Layout & Navigation E2E Tests (a Stack's Fold Area)
 */

const {
  describeE2E,
  sendPrefixCommand,
  waitForPaneCount,
  waitForLayoutSettled,
  waitForCondition,
} = require('./helpers/layout-helpers');
const { getCellSize } = require('./helpers/cell-grid');

// ==================== Scenario 4h: A stack's fold area ====================

describeE2E("Scenario 4h: A stack's fold area", {}, (ctx) => {
  // The folded rows of a stack share two rows on screen however many there
  // are, and the open row keeps the client's rows minus two: tmux's window is
  // made taller by the lines the folded rows take past those two
  // (docs/TMUX-TAGS-LAYOUT.md, "The fold area").
  test('five rows stacked in a 40-row client → the open pane has 37 rows in a 48-row window, the cards in the two rows over it → PANE mode S gives the window its 40 rows back', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    const tmux = async (format) =>
      Number(
        String(
          await ctx.session.runCommand(`display-message -p -t ${ctx.session.name} '${format}'`),
        ).trim(),
      );
    // Before anything is stacked the window is the client's rows.
    const clientRows = () => tmux('#{window_height}');
    // A client 40 rows tall: the viewport grown or shrunk by the rows it is
    // off, then the window waited on until tmux has taken the new size.
    for (let tries = 0; (await clientRows()) !== 40; tries++) {
      if (tries === 3) throw new Error(`no 40-row client (rows: ${await clientRows()})`);
      const rows = await clientRows();
      const { charHeight } = await getCellSize(page);
      const viewport = page.viewportSize();
      await page.setViewportSize({
        width: viewport.width,
        height: Math.round(viewport.height + (40 - rows) * charHeight),
      });
      await waitForCondition(
        page,
        async () => (await clientRows()) !== rows,
        10000,
        `the window to leave its ${rows} rows`,
      );
      await waitForLayoutSettled(page);
    }

    // PANE mode s five times: six rows, the newest open, five folded.
    for (let n = 2; n <= 6; n++) {
      await sendPrefixCommand(page, 'p');
      await page.keyboard.press('s');
      await waitForPaneCount(page, n);
    }
    await waitForCondition(
      page,
      async () => (await tmux('#{window_height}')) === 48 && (await tmux('#{pane_height}')) === 37,
      15000,
      async () =>
        `a 48-row window with a 37-row open pane (window ${await tmux('#{window_height}')}, pane ${await tmux('#{pane_height}')})`,
    );

    // On screen: the open pane is its header and 37 rows, and every folded
    // card is inside the two rows over it.
    const drawn = async () => {
      const { charHeight } = await getCellSize(page);
      return page.evaluate((ch) => {
        const open = document.querySelector('.pane-layout-item.pane-active');
        const cards = [...document.querySelectorAll('.pane-layout-item.pane-stack-card')];
        if (!open) return null;
        const box = open.getBoundingClientRect();
        return {
          openRows: Math.round(box.height / ch),
          cards: cards.length,
          inBand: cards.every((c) => {
            const r = c.getBoundingClientRect();
            return r.top >= box.top - 2 * ch - 1 && r.bottom <= box.top + 1;
          }),
        };
      }, charHeight);
    };
    await waitForCondition(
      page,
      async () => {
        const d = await drawn();
        return d !== null && d.openRows === 38 && d.cards === 5 && d.inBand;
      },
      10000,
      async () => `the open pane's 38 rows under five cards (${JSON.stringify(await drawn())})`,
    );

    // PANE mode S unstacks: the window is the client's 40 rows again.
    await sendPrefixCommand(page, 'p');
    await page.keyboard.press('Shift+S');
    await waitForCondition(
      page,
      async () => (await tmux('#{window_height}')) === 40,
      15000,
      async () => `the window back at 40 rows (${await tmux('#{window_height}')})`,
    );
  }, 150000);
});
