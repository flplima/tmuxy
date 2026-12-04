/**
 * Input & Interaction E2E Tests (Image Files Dropped on a Pane)
 */

const fs = require('fs');
const {
  describeE2E,
  runCommand,
  pressEnter,
  waitForCondition,
  waitForSettled,
} = require('./helpers');
const { splitPaneKeyboard, waitForPaneCount } = require('./helpers/layout-helpers');
const { ONE_PIXEL_PNG, withExpectedFiles, fileDrag, shownText } = require('./helpers/paste-image');
const { screenPixels, shownRunRect } = require('./helpers/selection-drag');
const { settled } = require('./helpers/wait');

const paneSelector = (id) => `.pane-layout-item[data-pane-id="${id}"]`;
const activePane = (page) => page.evaluate(() => window.app.view().activePaneId);

/** Give a pane the keyboard with a click, and wait until it has it. */
async function clickPane(page, id) {
  const { centre } = await spotsOf(page, id);
  await page.mouse.click(centre.x, centre.y);
  await waitForCondition(
    page,
    async () => (await activePane(page)) === id,
    5000,
    `the click to focus pane ${id}`,
  );
  await waitForSettled(page);
}

/** The panes marked as the drop target, with the area each covers on screen. */
const markedPanes = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-image-drop]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.paneId, width: r.width, height: r.height };
    }),
  );

/** A pane's centre, and a blank spot low in it where only its background shows. */
async function spotsOf(page, id) {
  const box = await page.locator(paneSelector(id)).boundingBox();
  const x = box.x + box.width / 2;
  return { centre: { x, y: box.y + box.height / 2 }, blank: { x, y: box.y + box.height * 0.85 } };
}

describeE2E('Drop an image file on a terminal pane', {}, (ctx) => {
  test('a PNG dropped on the pane without the keyboard marks that pane and pastes its path there, without submitting it', async () => {
    await withExpectedFiles([{ base64: ONE_PIXEL_PNG }], async ([expected]) => {
      const dragged = `${expected}.png`;
      fs.copyFileSync(expected, dragged);
      await ctx.setupPage();
      await splitPaneKeyboard(ctx.page, 'vertical');
      await waitForPaneCount(ctx.page, 2);
      await waitForSettled(ctx.page);
      // One pane waits for a path; the keyboard then goes to the other.
      const reading = await activePane(ctx.page);
      await runCommand(
        ctx.page,
        `printf 'DROP_%s\\n' READY; IFS= read -r image; cmp -s "$image" '${expected}' && printf '\\nDROP_%s\\n' VERIFIED`,
        'DROP_READY',
      );
      const focused = await ctx.page
        .locator('.pane-layout-item.pane-inactive:visible')
        .getAttribute('data-pane-id');
      await clickPane(ctx.page, focused);

      const target = await spotsOf(ctx.page, reading);
      const other = await spotsOf(ctx.page, focused);
      const blanks = [target.blank, other.blank];
      const before = await settled(() => screenPixels(ctx.page, blanks));
      const drag = await fileDrag(ctx.page, [dragged]);
      const url = ctx.page.url();

      // A drop outside every pane: the page stays, and nothing is typed.
      const tabs = await ctx.page.getByRole('tablist').first().boundingBox();
      const strip = { x: tabs.x + tabs.width / 2, y: tabs.y + tabs.height / 2 };
      await drag('dragEnter', strip);
      await drag('dragOver', strip);
      await drag('drop', strip);

      await drag('dragEnter', target.centre);
      await drag('dragOver', target.centre);
      await waitForCondition(
        ctx.page,
        async () => (await markedPanes(ctx.page)).length === 1,
        5000,
        'one pane to be marked as the drop target',
      );
      const [marked] = await markedPanes(ctx.page);
      expect(marked.id).toBe(reading);
      expect(marked.width).toBeGreaterThan(100);
      expect(marked.height).toBeGreaterThan(100);
      // The mark is paint the user sees, on that pane and not the other.
      const during = await settled(() => screenPixels(ctx.page, blanks));
      expect(during[0]).not.toEqual(before[0]);
      expect(during[1]).toEqual(before[1]);

      await drag('drop', target.centre);
      await waitForCondition(
        ctx.page,
        async () => /screenshot-[\w-]+\.png/.test(await shownText(ctx.page, paneSelector(reading))),
        10000,
        'the dropped image path to appear in the pane it was dropped on',
      );
      expect(await settled(() => markedPanes(ctx.page))).toEqual([]);
      const unsubmitted = await settled(() => shownText(ctx.page, paneSelector(reading)));
      expect(unsubmitted).not.toContain('DROP_VERIFIED');
      expect(unsubmitted.match(/screenshot-/g)).toHaveLength(1);
      expect(await settled(() => shownText(ctx.page, paneSelector(focused)))).not.toContain(
        'screenshot-',
      );
      expect(await settled(() => activePane(ctx.page))).toBe(focused);
      expect(ctx.page.url()).toBe(url);

      await clickPane(ctx.page, reading);
      await pressEnter(ctx.page);
      await shownRunRect(ctx.page, paneSelector(reading), 'DROP_VERIFIED');
    });
  });
});
