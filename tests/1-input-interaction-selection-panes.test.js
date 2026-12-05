/**
 * Input & Interaction E2E Tests (a mouse selection stays in its pane)
 */

const { describeE2E, runCommand, waitForCondition, afterFrames } = require('./helpers');
const {
  shownRunRect,
  selectedText,
  recordCopies,
  copiedText,
} = require('./helpers/selection-drag');

/** The tab's panes, left to right: id and rectangle. */
async function panesLeftToRight(page) {
  const panes = await page.evaluate(() =>
    [...document.querySelectorAll('.pane-layout-item[data-pane-id]')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        id: el.getAttribute('data-pane-id'),
        box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
      };
    }),
  );
  return panes.sort((a, b) => a.box.left - b.box.left);
}

/**
 * Every rectangle the selection paints, as the user sees it: the range's own
 * boxes with an area, and the fill a row it runs past gets to the pane's edge.
 */
async function paintedSelection(page) {
  return await page.evaluate(() => {
    const boxes = [];
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      boxes.push(...selection.getRangeAt(0).getClientRects());
    }
    for (const row of document.querySelectorAll('.terminal-line-selected-on')) {
      boxes.push(row.getBoundingClientRect());
    }
    return boxes
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }));
  });
}

const outside = (r, box) =>
  r.left < box.left - 1 ||
  r.right > box.right + 1 ||
  r.top < box.top - 1 ||
  r.bottom > box.bottom + 1;

/** Press on `from`'s first cell, sweep to `(x, y)` in steps, pause and release there. */
async function dragTo(page, from, x, y) {
  await page.mouse.move(from.first, from.y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 15 });
  await afterFrames(page, 2);
  await page.mouse.move(x + 0.5, y);
  await page.mouse.up();
  // The fill past a row's end follows the selection a frame later.
  await afterFrames(page, 2);
}

describeE2E('A mouse selection stays in its pane', {}, (ctx) => {
  test('a drag that runs into the next pane highlights and copies only the pane it started in, either way', async () => {
    await ctx.setupTwoPanes('vertical');
    const [left, right] = await panesLeftToRight(ctx.page);
    const leftScope = `.pane-layout-item[data-pane-id="${left.id}"]`;
    const rightScope = `.pane-layout-item[data-pane-id="${right.id}"]`;

    // Text in both: the new pane on the right is the active one.
    await runCommand(ctx.page, "printf 'NEIGHBOUR_%s\\n' 1 2 3 4 5", 'NEIGHBOUR_5');
    await ctx.page.mouse.click(
      (left.box.left + left.box.right) / 2,
      (left.box.top + left.box.bottom) / 2,
    );
    await runCommand(ctx.page, "printf 'ORIGIN_%s\\n' 1 2 3 4 5", 'ORIGIN_5', 20000, {
      scope: leftScope,
    });
    await recordCopies(ctx.page);

    // 1. From the left pane's text, out past its right edge and three rows
    //    down, deep into the right pane's text. The selection stops at the
    //    left pane's edge: nothing is painted over the right pane, and the
    //    release copies the left pane's rows alone.
    const origin = await shownRunRect(ctx.page, leftScope, 'ORIGIN_2');
    await dragTo(
      ctx.page,
      origin,
      right.box.left + 200,
      origin.y + 3 * (origin.box.bottom - origin.box.top),
    );
    const painted = await paintedSelection(ctx.page);
    expect(painted.length).toBeGreaterThan(0);
    expect(painted.filter((r) => outside(r, left.box))).toEqual([]);
    const selected = await selectedText(ctx.page);
    expect(selected).toContain('ORIGIN_2');
    expect(selected).toContain('ORIGIN_5');
    expect(selected).not.toContain('NEIGHBOUR');
    await waitForCondition(
      ctx.page,
      async () => (await copiedText(ctx.page)) !== null,
      5000,
      'the release to copy the selection',
    );
    const copied = await copiedText(ctx.page);
    expect(copied).toMatch(/^ORIGIN_2\n.*ORIGIN_5/s);
    expect(copied).not.toContain('NEIGHBOUR');

    // 2. The other way: from the right pane, back over the divider into the
    //    left pane, which comes first in the page. The selection holds at the
    //    right pane's left edge.
    await ctx.page.evaluate(() => {
      window.__copied = null;
    });
    const back = await shownRunRect(ctx.page, rightScope, 'NEIGHBOUR_2');
    await dragTo(ctx.page, back, left.box.left + 20, back.y + 2 * (back.box.bottom - back.box.top));
    const paintedBack = await paintedSelection(ctx.page);
    expect(paintedBack.length).toBeGreaterThan(0);
    expect(paintedBack.filter((r) => outside(r, right.box))).toEqual([]);
    const selectedBack = await selectedText(ctx.page);
    expect(selectedBack).toContain('NEIGHBOUR_2');
    expect(selectedBack).not.toContain('ORIGIN');
    await waitForCondition(
      ctx.page,
      async () => (await copiedText(ctx.page)) !== null,
      5000,
      'the release to copy the selection',
    );
    const copiedBack = await copiedText(ctx.page);
    expect(copiedBack).not.toContain('ORIGIN');
  }, 120000);
});
