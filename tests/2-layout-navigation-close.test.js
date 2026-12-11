/**
 * A closed pane does not vanish: a still copy of its last frame folds to its
 * outer edge and fades while the pane beside it grows into the room, then
 * the copy is gone and the layout is the one tmux drew.
 */

const {
  describeE2E,
  waitForPaneCount,
  splitPaneKeyboard,
  waitForCondition,
} = require('./helpers/layout-helpers');

/**
 * Watches the close in the page: the closed pane's copy (caught the moment it
 * lands, and every frame after) and the pane left, each as drawn on screen.
 */
function watchClose(page, closing, survivor) {
  return page.evaluate(
    ([closingId, survivorId]) => {
      const layout = document.querySelector('.pane-layout');
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          width: r.width,
          opacity: parseFloat(getComputedStyle(el).opacity),
        };
      };
      const seen = {
        copy: [],
        survivor: [],
        closed: rect(layout.querySelector(`.pane-layout-item[data-pane-id="${closingId}"]`)),
      };
      const read = () => {
        const copy = layout.querySelector(`.pane-leaving[data-leaving-pane="${closingId}"]`);
        if (copy) seen.copy.push(rect(copy));
        const left = layout.querySelector(`.pane-layout-item[data-pane-id="${survivorId}"]`);
        if (left) seen.survivor.push(rect(left));
      };
      const observer = new MutationObserver(read);
      observer.observe(layout, { childList: true });
      const frame = () => {
        read();
        if (!seen.done) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      window.__closeWatch = { seen, stop: () => observer.disconnect() };
    },
    [closing, survivor],
  );
}

describeE2E('Scenario 4h: A closed pane folds away', {}, (ctx) => {
  test("the header's ✕ closes the right pane → its copy folds to the right edge and fades while the left pane grows → only the left pane is left", async () => {
    await ctx.setupPage();
    const { page } = ctx;
    await splitPaneKeyboard(page, 'vertical');
    await waitForPaneCount(page, 2);
    const [left, right] = await page.evaluate(() =>
      [...document.querySelectorAll('.pane-layout-item[data-pane-id]')]
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
        .map((el) => el.dataset.paneId),
    );

    await watchClose(page, right, left);
    await page.click(`.pane-layout-item[data-pane-id="${right}"] .pane-header-close`);
    await waitForPaneCount(page, 1);
    await waitForCondition(
      page,
      () => page.evaluate(() => !document.querySelector('.pane-leaving')),
      10000,
      'the closed pane’s copy to be gone',
    );
    const seen = await page.evaluate(() => {
      window.__closeWatch.seen.done = true;
      window.__closeWatch.stop();
      return window.__closeWatch.seen;
    });

    // The copy starts where the pane was, at full strength, and only ever
    // narrows against the outer (right) edge and fades.
    expect(seen.copy.length).toBeGreaterThan(0);
    const [first] = seen.copy;
    expect(Math.abs(first.left - seen.closed.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.width - seen.closed.width)).toBeLessThanOrEqual(1);
    for (const [a, b] of seen.copy.slice(1).map((c, i) => [seen.copy[i], c])) {
      expect(b.width).toBeLessThanOrEqual(a.width + 1);
      expect(b.opacity).toBeLessThanOrEqual(a.opacity + 0.02);
      expect(Math.abs(b.right - seen.closed.right)).toBeLessThanOrEqual(1);
    }
    // The pane left only grows, and ends over the whole room.
    const widths = seen.survivor.map((s) => s.width);
    widths.slice(1).forEach((w, i) => expect(w).toBeGreaterThanOrEqual(widths[i] - 1));
    const [end] = seen.survivor.slice(-1);
    expect(end.right).toBeGreaterThan(seen.closed.right - seen.closed.width / 2);
  }, 60000);
});
