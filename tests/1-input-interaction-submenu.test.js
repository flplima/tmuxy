/**
 * Input & Interaction E2E Tests (Submenus under the mouse)
 *
 * The way from an entry to a lower row of its submenu slants across the
 * entries below it. They let the pointer pass, and take over only when it
 * goes down the menu instead or stops on one of them.
 */

const { describeE2E, afterFrames, waitForCondition } = require('./helpers');

describeE2E('Scenario: the mouse on its way to a submenu', {}, (ctx) => {
  /** The app menu's entries that open a submenu, and the rows of the one open. */
  const read = () =>
    ctx.page.evaluate(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, width: r.width, y: r.top + r.height / 2 };
      };
      const [menu] = document.querySelectorAll('[role="menu"]');
      const parents = [...(menu?.querySelectorAll('[aria-haspopup="menu"]') ?? [])];
      const open = parents.findIndex((el) => el.getAttribute('aria-expanded') === 'true');
      const submenu = document.getElementById(parents[open]?.getAttribute('aria-controls'));
      const rows = [...(submenu?.querySelectorAll('[role^="menuitem"]') ?? [])];
      return {
        parents: parents.map(box),
        open,
        rows: rows.map((el) => ({ ...box(el), lit: el.matches(':hover') })),
      };
    });

  const waitForOpen = (index, what) =>
    waitForCondition(
      ctx.page,
      async () => {
        const now = await read();
        return now.open === index && now.rows.length > 0 && now;
      },
      5000,
      what,
    );

  test('slanting to a lower row keeps the submenu open; going straight down, or stopping on an entry, opens that one', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    await page.click('.app-menu-button');
    await waitForCondition(
      page,
      async () => (await read()).parents.length > 2,
      5000,
      'the app menu to open',
    );
    const { parents } = await read();
    const [first, second] = parents;
    const start = first.left + first.width * 0.5;

    // 1. From the first entry to the last row of its submenu, over the entries below.
    await page.mouse.move(start, first.y);
    const { rows } = await waitForOpen(0, 'the first submenu to open');
    const last = rows[rows.length - 1];
    expect(last.y).toBeGreaterThan(second.y);
    await page.mouse.move(last.left + 20, last.y, { steps: 25 });
    await afterFrames(page, 2);
    const arrived = await waitForOpen(0, 'the first submenu to be the one still open');
    expect(arrived.rows.map((row) => row.lit)).toEqual(rows.map((_, i) => i === rows.length - 1));

    // 2. Straight down the menu, the next entry opens its own.
    await page.mouse.move(start, first.y, { steps: 10 });
    await waitForOpen(0, 'the first submenu to stay open on the way back');
    await page.mouse.move(start, second.y, { steps: 6 });
    await waitForOpen(1, 'the second submenu to open');

    // 3. On a slant, but stopping on the next entry: it is the one meant.
    await page.mouse.move(start, first.y, { steps: 6 });
    await waitForOpen(0, 'the first submenu to open again');
    await page.mouse.move(start + (second.y - first.y), second.y, { steps: 6 });
    await waitForOpen(1, 'the second submenu to open once the pointer rests on it');
  }, 120000);
});
