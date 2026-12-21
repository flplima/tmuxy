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
const { tmuxyCli } = require('./helpers/cli');
const { openSession } = require('./helpers/e2e-context');
const { waitForMonitorGone } = require('./helpers/monitor');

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

// ==================== Scenario 4i: Moving a stack's rows ====================

/** The window's panes in `ctx`'s session, top to bottom and left to right, as tmux lays them out. */
const panesOf = async (ctx) =>
  String(
    await ctx.session.runCommand(
      `list-panes -t ${ctx.session.name} -F '#{pane_id} #{pane_top} #{pane_left} #{pane_width} #{pane_active} #{pane_height}'`,
    ),
  )
    .trim()
    .split('\n')
    .map((line) => {
      const [id, top, left, width, active, height] = line.trim().split(' ');
      return { id, top: +top, left: +left, width: +width, active: active === '1', height: +height };
    })
    .sort((a, b) => a.top - b.top || a.left - b.left);

/** The first-level rows tmux has in `ctx`'s session, each its panes left to right. */
const rowsOf = async (ctx) => {
  const byTop = new Map();
  for (const p of await panesOf(ctx)) byTop.set(p.top, [...(byTop.get(p.top) ?? []), p.id]);
  return [...byTop.values()];
};

/** PANE mode s `n - 1` times: `n` rows stacked, the newest open. */
const stackRows = async (page, n) => {
  for (let k = 2; k <= n; k++) {
    await sendPrefixCommand(page, 'p');
    await page.keyboard.press('s');
    await waitForPaneCount(page, k);
  }
  await waitForLayoutSettled(page);
};

describeE2E("Scenario 4i: A stack's rows moved by dragging their cards", {}, (ctx) => {
  const panes = () => panesOf(ctx);
  const rows = () => rowsOf(ctx);

  /**
   * The card holding `id` pressed by its header and dragged onto the top
   * edge of the card holding `onto`, aimed again until the line shows the
   * slot before that card's row (the cards may still be sliding from the
   * last change), then let go. The header is pressed once the cards stop
   * moving, as a stack folding again after a click still slides them.
   */
  const dragCard = async (page, id, onto) => {
    await waitForLayoutSettled(page);
    const slot = String((await rows()).findIndex((row) => row.includes(onto)));
    const box = (sel) => page.locator(sel).boundingBox();
    const head = await box(`.pane-layout-item[data-pane-id="${id}"] .pane-header`);
    await page.mouse.move(head.x + head.width / 4, head.y + head.height / 2);
    await page.mouse.down();
    const shown = () =>
      page.evaluate(() => document.querySelector('.pane-stack-slot')?.dataset.stackSlot ?? null);
    await waitForCondition(
      page,
      async () => {
        const target = await box(`.pane-layout-item[data-pane-id="${onto}"]`);
        await page.mouse.move(target.x + 40, target.y + 1, { steps: 4 });
        return (await shown()) === slot;
      },
      10000,
      async () => `the line at slot ${slot}, before ${onto} (shows ${await shown()})`,
    );
    await page.mouse.up();
  };

  test('four rows stacked → the nearest card dragged up between the first two → tmux has it there, nothing swapped and the open row still open → that row split in two and dragged up one by its right half → the layout has both halves one row up, their widths kept', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    // PANE mode s three times: four rows, the newest open, three folded above it.
    await stackRows(page, 4);
    const [[a], [b], [c], [open]] = await rows();
    await page.locator('.pane-stack-card').nth(2).waitFor({ state: 'visible' });

    // The nearest card, c, up between a and b: a move, not a swap, the open row still open.
    const shape = async () => ({
      rows: await rows(),
      active: (await panes()).find((p) => p.active)?.id,
    });
    const reaches = (want, what) =>
      waitForCondition(
        page,
        async () => JSON.stringify(await shape()) === JSON.stringify(want),
        10000,
        async () => `${what} (${JSON.stringify(await shape())})`,
      );
    await dragCard(page, c, b);
    await reaches({ rows: [[a], [c], [b], [open]], active: open }, `rows ${a} ${c} ${b} ${open}`);

    // b split beside itself from its own shell, which opens that row (the top
    // card tucked behind the next, so tmux's list counts the panes); a click on
    // the old open row's header opens it again: the nearest card is a row of two.
    tmuxyCli(['pane', 'split', '-h'], { TMUX_PANE: b });
    await waitForCondition(
      page,
      async () => (await panes()).length === 5,
      10000,
      'tmux has 5 panes',
    );
    await waitForLayoutSettled(page);
    await page.locator(`.pane-layout-item[data-pane-id="${open}"] .pane-header`).click();
    let pair = [];
    await waitForCondition(
      page,
      async () => {
        pair = (await rows())[2];
        return pair.length === 2;
      },
      10000,
      'the nearest card a row of two',
    );
    const widths = async () =>
      (await panes()).filter((p) => pair.includes(p.id)).map((p) => p.width);
    const before = await widths();

    // Dragged by its right half up one, between a and c: the whole row moves,
    // tmux's layout has the side-by-side cell second, both widths kept.
    const pairSecond = async () => {
      const layout = String(
        await ctx.session.runCommand(
          `display-message -p -t ${ctx.session.name} '#{window_layout}'`,
        ),
      ).trim();
      return layout.startsWith('{')
        ? JSON.parse(layout).L.c[1].t === 'h'
        : /^[0-9a-f]{4},\d+x\d+,0,0\[\d+x\d+,0,0,\d+,\d+x\d+,0,\d+\{/.test(layout);
    };
    await dragCard(page, pair[1], c);
    await reaches({ rows: [[a], pair, [c], [open]], active: open }, 'the pair one row up');
    await waitForCondition(
      page,
      async () => (await pairSecond()) && JSON.stringify(await widths()) === JSON.stringify(before),
      10000,
      async () => `the pair second in the layout, widths ${before} (${await widths()})`,
    );
  }, 150000);
});

// ============ Scenario 4j: Adding a stack's row, and Shift-dragging one out and back ============

describeE2E(
  "Scenario 4j: A stack's rows added, and taken out and back by a Shift drag",
  {},
  (ctx) => {
    const panes = () => panesOf(ctx);
    const rows = () => rowsOf(ctx);
    const settles = (page, want, what) =>
      waitForCondition(
        page,
        async () => JSON.stringify(await want.read()) === JSON.stringify(want.is),
        10000,
        async () => `${what} (${JSON.stringify(await want.read())})`,
      );
    const item = (id) => `.pane-layout-item[data-pane-id="${id}"]`;
    const active = async () => (await panes()).find((p) => p.active)?.id;

    /**
     * `id` pressed by its header, Shift held, dragged to `to`, let go once
     * `cue` shows. Measured once the panes stop moving: a pane still sliding
     * to its place has its header over a neighbour's.
     */
    const shiftDragOf = async (page, id, to, cue) => {
      await waitForLayoutSettled(page);
      const head = await page.locator(`${item(id)} .pane-header`).boundingBox();
      await page.mouse.move(head.x + head.width / 4, head.y + head.height / 2);
      await page.mouse.down();
      await page.keyboard.down('Shift');
      const at = await to();
      await page.mouse.move(at.x, at.y, { steps: 8 });
      await page.locator(cue).waitFor({ state: 'visible', timeout: 5000 });
      await page.mouse.up();
      await page.keyboard.up('Shift');
    };

    test('two rows stacked → PANE mode s adds a third: the open pane keeps its rows, the one that was open folded', async () => {
      await ctx.setupPage();
      const page = ctx.page;
      await stackRows(page, 2);
      const [[first], [open]] = await rows();
      const openRows = (await panes()).find((p) => p.id === open).height;

      await sendPrefixCommand(page, 'p');
      await page.keyboard.press('s');
      await waitForPaneCount(page, 3);
      // The new row at the bottom with the keyboard, as many rows as the open
      // one had; the one that was open folded to its line, the first as it was.
      const shape = async () => {
        const all = await panes();
        const [[a], [b], [c]] = await rows();
        const at = (id) => all.find((p) => p.id === id);
        return {
          order: [a, b],
          folded: [at(a).height, at(b).height],
          open: { active: at(c).active, rows: at(c).height },
        };
      };
      await settles(
        page,
        {
          read: shape,
          is: { order: [first, open], folded: [1, 1], open: { active: true, rows: openRows } },
        },
        `the new row open with ${openRows} rows over two folded`,
      );
    }, 90000);

    test('two rows stacked → the folded card Shift-dragged onto the open pane’s right half → the two panes side by side, no stack left', async () => {
      await ctx.setupPage();
      const page = ctx.page;
      await stackRows(page, 2);
      const [[folded], [open]] = await rows();
      await page.locator('.pane-stack-card').first().waitFor({ state: 'visible' });

      await shiftDragOf(
        page,
        folded,
        async () => {
          const o = await page.locator(item(open)).boundingBox();
          return { x: o.x + o.width * 0.8, y: o.y + o.height / 2 };
        },
        '.pane-leave-ghost',
      );
      await settles(
        page,
        {
          read: async () => ({ rows: await rows(), active: await active() }),
          is: { rows: [[open, folded]], active: open },
        },
        `${folded} beside ${open}, nothing folded`,
      );
      await page.locator(`${item(folded)}:not(.pane-stack-card)`).waitFor({ state: 'visible' });
      await page.locator('.pane-stack-card').first().waitFor({ state: 'hidden' });
    }, 90000);

    test('four rows stacked → the nearest card Shift-dragged onto the open row’s right half → two panes side by side in the open row, one fewer folded → Shift-dragged back into the fold area → folded again, same order', async () => {
      await ctx.setupPage();
      const page = ctx.page;
      await stackRows(page, 4);
      const before = await rows();
      const [[a], [b], [c], [open]] = before;
      await page.locator('.pane-stack-card').nth(2).waitFor({ state: 'visible' });
      const box = (sel) => page.locator(sel).boundingBox();
      const shiftDrag = (id, to, cue) => shiftDragOf(page, id, to, cue);

      // The nearest card, c, onto the right half of the open pane: it leaves the
      // stack beside it, the keyboard still on the open pane.
      await shiftDrag(
        c,
        async () => {
          const o = await box(item(open));
          return { x: o.x + o.width * 0.8, y: o.y + o.height / 2 };
        },
        '.pane-leave-ghost',
      );
      await settles(
        page,
        {
          read: async () => ({ rows: await rows(), active: await active() }),
          is: { rows: [[a], [b], [open, c]], active: open },
        },
        `${c} beside ${open}, two folded`,
      );
      await page.locator(`${item(c)}:not(.pane-stack-card)`).waitFor({ state: 'visible' });

      // Back into the fold area, at the open row's edge: the cards make room, it
      // folds there again, and the stack is as it was.
      await shiftDrag(
        c,
        async () => {
          const top = await box(item(a));
          const o = await box(item(open));
          return { x: top.x + top.width / 2, y: o.y - 1 };
        },
        '.pane-stack-ghost',
      );
      await settles(
        page,
        {
          read: async () => ({ rows: await rows(), active: await active() }),
          is: { rows: before, active: open },
        },
        'the stack as it was',
      );
    }, 150000);
  },
);

// ==================== Scenario 4l: A stack met on connecting ====================

describeE2E('Scenario 4l: A stack the server meets when it connects', {}, (ctx) => {
  // tmux tells of a layout only when it changes. With one folded row the
  // window needs no extra rows, and a monitor attaching resizes only the
  // current tab, so a stack on another tab is met already its size and
  // shape: the window list is all the server hears of it.
  test('two rows stacked → another tab current → the page left until the server lets go of tmux → back, the stacked tab picked: the card over the open row → a click on it opens it', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    const session = ctx.session.name;
    await sendPrefixCommand(page, 'p');
    await page.keyboard.press('s');
    await waitForPaneCount(page, 2);
    // The panes on screen: whether each is a card, and its height.
    const drawn = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.pane-layout-item[data-pane-id]')]
          .filter((el) => el.getBoundingClientRect().height > 0)
          .map((el) => ({
            id: el.dataset.paneId,
            card: el.classList.contains('pane-stack-card'),
            active: el.classList.contains('pane-active'),
            height: el.getBoundingClientRect().height,
          })),
      );
    const stackedAround = async (openId) => {
      const panes = await drawn();
      const open = panes.find((p) => !p.card);
      return (
        panes.length === 2 &&
        panes.some((p) => p.card) &&
        open.active &&
        (openId === undefined || open.id === openId) &&
        panes.every((p) => p === open || open.height > 4 * p.height)
      );
    };
    const stacked = (openId, what) =>
      waitForCondition(
        page,
        () => stackedAround(openId),
        15000,
        async () => `${what} (${JSON.stringify(await drawn())})`,
      );
    await stacked(undefined, 'a card over the open pane');

    // Another tab current: a monitor attaching resizes the current tab only.
    const { activeTabId: stackTab, activePaneId: here } = await page.evaluate(() =>
      window.app.view(),
    );
    tmuxyCli(['tab', 'create'], { TMUX_PANE: here });
    await waitForCondition(
      page,
      () => page.evaluate((tab) => window.app.view().activeTabId !== tab, stackTab),
      15000,
      'the new tab current',
    );
    await page.goto('about:blank');
    await waitForMonitorGone(session, 30000);
    await openSession(page, session);
    tmuxyCli(['tab', 'select', stackTab], { TMUX_PANE: here });
    await stacked(undefined, 'the same stack after connecting again');

    await waitForLayoutSettled(page);
    const card = (await drawn()).find((p) => p.card).id;
    await page.locator(`.pane-layout-item[data-pane-id="${card}"] .pane-header`).click();
    await stacked(card, `the clicked card ${card} to open`);
  }, 120000);
});
