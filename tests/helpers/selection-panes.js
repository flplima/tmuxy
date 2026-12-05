/**
 * A mouse selection stays in the pane, or the float, it started in: the two
 * scenarios, run on Chromium (1-input-interaction-selection-panes.test.js)
 * and on WebKit (11-webkit.test.js), where a focus move collapses a selection.
 */

const {
  runCommand,
  typeInTerminal,
  pressEnter,
  waitForTerminalText,
  waitForCondition,
  afterFrames,
} = require('./index');
const { openFloatFromCli, waitForKeyboardTarget } = require('./layout-helpers');
const {
  shownRunRect,
  dragSelect,
  dragTo,
  selectedText,
  paintedSelection,
  outside,
  recordCopies,
  copiedText,
} = require('./selection-drag');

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

/** Type a command into the float's own terminal and wait for its output there. */
async function runInFloat(page, floatScope, command, expected) {
  await typeInTerminal(page, command, { target: `${floatScope} [role="log"]` });
  await pressEnter(page);
  await waitForTerminalText(page, expected, 20000, {
    scope: floatScope,
    notOnLineWith: command.slice(0, 12),
  });
}

/** A drag that runs into the next pane, either way. */
async function dragStaysInItsPane(ctx) {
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
}

/** A drag over a float's text, and one that leaves the float. */
async function dragStaysInItsFloat(ctx) {
  await ctx.setupPage();
  // Text behind the float, where a drag out of it ends.
  await runCommand(ctx.page, "printf 'BEHIND_%s\\n' $(seq 1 60)", 'BEHIND_60');
  const floatId = await openFloatFromCli(ctx);
  const floatScope = `.float-container[data-pane-id="${floatId}"]`;
  await runInFloat(ctx.page, floatScope, "printf 'FLOAT_%s\\n' 1 2 3 4 5", 'FLOAT_5');
  await recordCopies(ctx.page);
  const floatBox = await ctx.page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }, floatScope);

  // 1. A drag over one run of the float's text selects exactly it, paints
  //    it inside the float, and the release copies it.
  const run = await shownRunRect(ctx.page, floatScope, 'FLOAT_3');
  await dragSelect(ctx.page, run);
  await afterFrames(ctx.page, 2);
  const selected = await selectedText(ctx.page);
  expect(selected).toBe('FLOAT_3');
  const painted = await paintedSelection(ctx.page);
  expect(painted.length).toBeGreaterThan(0);
  expect(painted.filter((r) => outside(r, floatBox))).toEqual([]);
  await waitForCondition(
    ctx.page,
    async () => (await copiedText(ctx.page)) === 'FLOAT_3',
    5000,
    'the release to copy the float text',
  );

  // 2. From the float's text out past its right edge, over the pane behind
  //    it: the selection stops at the float's edge, the pane behind is not
  //    highlighted or copied, and the float is still open.
  await ctx.page.evaluate(() => {
    window.__copied = null;
  });
  const from = await shownRunRect(ctx.page, floatScope, 'FLOAT_2');
  await dragTo(ctx.page, from, floatBox.right + 60, from.y + 2 * (from.box.bottom - from.box.top));
  const paintedOut = await paintedSelection(ctx.page);
  expect(paintedOut.length).toBeGreaterThan(0);
  expect(paintedOut.filter((r) => outside(r, floatBox))).toEqual([]);
  const selectedOut = await selectedText(ctx.page);
  expect(selectedOut).toContain('FLOAT_2');
  expect(selectedOut).toContain('FLOAT_4');
  expect(selectedOut).not.toContain('BEHIND');
  await waitForCondition(
    ctx.page,
    async () => (await copiedText(ctx.page)) !== null,
    5000,
    'the release to copy the selection',
  );
  const copiedOut = await copiedText(ctx.page);
  expect(copiedOut).not.toContain('BEHIND');
  // The release did not land as a click on the backdrop, which closes a float.
  const floatsOpen = await ctx.page.locator(floatScope).count();
  expect(floatsOpen).toBe(1);

  // 3. A plain click in the float drops the selection and typing still
  //    lands in the float.
  await ctx.page.mouse.click(from.first, from.y + 6 * (from.box.bottom - from.box.top));
  await waitForCondition(
    ctx.page,
    async () => (await selectedText(ctx.page)) === '',
    5000,
    'the click to drop the selection',
  );
  await waitForKeyboardTarget(ctx.page, 'focused-float');
  await ctx.page.keyboard.type('echo STILL_$((40+2))');
  await pressEnter(ctx.page);
  await waitForTerminalText(ctx.page, 'STILL_42', 20000, { scope: floatScope });
}

module.exports = { dragStaysInItsPane, dragStaysInItsFloat };
