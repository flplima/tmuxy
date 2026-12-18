/**
 * Input & Interaction E2E Tests (mouse reports a program can lose)
 *
 * A program in a pane asks for press and release reports in SGR (`?1000h`,
 * `?1006h`) and prints each one it reads. Two gestures that leave the happy
 * path: a fast run of clicks, whose third and later presses used to be taken
 * for the app's line selection, and a press let go outside the pane, whose
 * release used to be lost.
 */

const {
  describeE2E,
  waitForShellPrompt,
  waitForCondition,
  getTerminalText,
  startMouseCapture,
  readMouseEvents,
  stopMouseCapture,
  ensureMouseCaptureStopped,
} = require('./helpers');
const { gridOf } = require('./helpers/mouse-cells');

/** How many times the pane shows `line`, as the user reads it. */
async function shownCount(page, line) {
  const text = await getTerminalText(page, { scope: '.pane-active' });
  return text.split('\n').filter((row) => row.trim() === line).length;
}

/** Wait until the pane shows `line` exactly `count` times. */
async function waitForShown(page, line, count) {
  await waitForCondition(
    page,
    async () => (await shownCount(page, line)) === count,
    10000,
    async () =>
      `the pane to show "${line}" ${count} times, it shows it ${await shownCount(page, line)}`,
  );
}

describeE2E('Scenario 7e: Every press a program asked for is reported, and released', {}, (ctx) => {
  afterEach(async () => {
    await ensureMouseCaptureStopped(ctx);
  }, ctx.hookTimeout);

  test('five fast clicks reach the program as five presses and five releases, and a press let go over the tab strip is released once', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    await startMouseCapture(ctx, { modes: [1000, 1006] });
    const page = ctx.page;
    const grid = await gridOf(page, '.pane-active');

    // A fast run: one call, five down and up pairs inside the multi-click
    // window, so the browser counts them 1 to 5.
    const col = 6;
    const row = 3;
    await page.mouse.click(grid.x + (col + 0.5) * grid.cellW, grid.y + (row + 0.5) * grid.cellH, {
      clickCount: 5,
    });
    const press = `press:btn=0:x=${col + 1}:y=${row + 1}`;
    const release = `release:btn=0:x=${col + 1}:y=${row + 1}`;
    await waitForShown(page, press, 5);
    await waitForShown(page, release, 5);

    // A press inside the pane, let go over the tab strip.
    const strip = await page.getByRole('tablist', { name: 'Tabs', exact: true }).boundingBox();
    expect(strip).not.toBeNull();
    const releasesBefore = (await readMouseEvents(0, 200)).filter(
      (e) => e.type === 'release',
    ).length;
    await page.mouse.move(grid.x + 10.5 * grid.cellW, grid.y + 2.5 * grid.cellH);
    await page.mouse.down();
    await waitForShown(page, 'press:btn=0:x=11:y=3', 1);
    await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2, { steps: 4 });
    await page.mouse.up();
    const outside = await waitForCondition(
      page,
      async () => {
        const seen = (await readMouseEvents(0, 200)).filter((e) => e.type === 'release');
        return seen.length > releasesBefore ? seen : null;
      },
      10000,
      'the program to read the release let go over the tab strip',
    );
    expect(outside).toHaveLength(releasesBefore + 1);
    const last = outside[outside.length - 1];
    expect(last.btn).toBe(0);
    await waitForShown(page, `release:btn=0:x=${last.x}:y=${last.y}`, 1);

    await stopMouseCapture(ctx);
  }, 120000);
});
