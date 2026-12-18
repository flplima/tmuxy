/**
 * Input & Interaction E2E Tests (where a copied line ends)
 *
 * A row is joined to the next on a copy only when tmux soft-wrapped it there.
 * A rule as wide as the pane and then a newline keeps its line break; a path
 * longer than the pane, which tmux wrapped, copies as one line. Both from the
 * live screen (the browser's selection) and from the scrollback (the client's
 * copy, over the rows it fetched).
 */

const {
  describeE2E,
  focusPage,
  runCommand,
  getCopyModeState,
  waitForCopyMode,
} = require('./helpers');
const {
  runRect,
  shownRunRect,
  dragSelect,
  recordCopies,
  copiedText,
} = require('./helpers/selection-drag');
const { waitUntil } = require('./helpers/wait');

/**
 * A rule drawn to the pane's last column, a line after it, and a path
 * longer than the pane. printf builds each marker, so the typed command line
 * holds none of them.
 */
const PRINT_ROWS = [
  'c=$(tput cols)',
  "printf '%*s\\n' $c '' | tr ' ' =",
  "printf 'NEXT_%s\\n' LINE",
  'printf "/srv/%0${c}d/q3-%s.csv\\n" 0 report',
].join('; ');

const RULE_THEN_NEXT = /^=+\nNEXT_LINE$/m;
const WHOLE_PATH = /^\/srv\/0+\/q3-report\.csv$/m;

/** What `act` puts on the clipboard, read off the copy event it fires. */
async function copyOf(page, act, what) {
  await page.evaluate(() => {
    window.__copied = null;
  });
  await act();
  return waitUntil(() => copiedText(page), { what });
}

describeE2E('Where a copied line ends', {}, (ctx) => {
  test('a rule as wide as the pane copies with its line break and a wrapped path copies whole, from the screen and from the scrollback', async () => {
    await ctx.setupPage();
    await focusPage(ctx.page);
    await runCommand(ctx.page, PRINT_ROWS, 'q3-report.csv');
    await recordCopies(ctx.page);

    // The prompt is back below the path, so no row moves after it is measured.
    const pathTail = await shownRunRect(ctx.page, '.pane-layout-item', 'q3-report.csv');
    const pathHead = await runRect(ctx.page, '.pane-layout-item', '/srv/0');
    const rule = await runRect(ctx.page, '.pane-layout-item', '==========');
    const next = await runRect(ctx.page, '.pane-layout-item', 'NEXT_LINE');

    // 1. A drag on the live screen from the rule to the end of the next line.
    //    The rule fills its row to the last column, and it used to be joined
    //    to NEXT_LINE as if it had wrapped.
    const ruleCopy = await copyOf(
      ctx.page,
      () => dragSelect(ctx.page, rule, next),
      'the drag over the rule and the next line to copy',
    );
    expect(ruleCopy).toMatch(RULE_THEN_NEXT);
    expect(ruleCopy.split('\n')).toHaveLength(2);

    // 2. A drag over the path's two rows pastes it as the one line it is.
    const pathCopy = await copyOf(
      ctx.page,
      () => dragSelect(ctx.page, pathHead, pathTail),
      'the drag over the wrapped path to copy',
    );
    expect(pathCopy).toMatch(WHOLE_PATH);
    expect(pathCopy).not.toContain('\n');

    // 3. The same rows from the scrollback: select-all opens the scroll view
    //    over every row tmux holds, and the copy key takes them all.
    await ctx.page.keyboard.press('Control+Shift+a');
    await waitUntil(
      async () => {
        const cs = await getCopyModeState(ctx.page);
        return (
          cs?.mode === 'scroll' &&
          cs.selectionMode === 'line' &&
          !cs.loading &&
          cs.loadedRanges?.[0]?.[0] === 0 &&
          cs.cursorRow === cs.totalLines - 1
        );
      },
      {
        what: 'select-all to cover the loaded scrollback',
        saw: () => getCopyModeState(ctx.page),
        deadline: 15000,
      },
    );
    const scrollbackCopy = await copyOf(
      ctx.page,
      () => ctx.page.keyboard.press('Control+Shift+c'),
      'the copy key to copy the selected scrollback',
    );
    expect(scrollbackCopy).toMatch(RULE_THEN_NEXT);
    expect(scrollbackCopy).toMatch(WHOLE_PATH);
    await waitForCopyMode(ctx.page, false);
  }, 120000);
});
