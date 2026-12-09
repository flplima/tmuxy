/**
 * Every tab ends in a close button: dimmed at rest, its full colour while the
 * pointer is on the tab, and there whatever the tab is doing. While the tab
 * has a state (working, an error), its state mark takes the tab's icon's
 * place at its start, in the same box. A click on the button closes that
 * tab, not the one you are in, a busy one after the usual question.
 */

const { describeE2E, waitForShellPrompt, waitForWindowCount } = require('./helpers');
const { createWindowKeyboard } = require('./helpers/window-ops');
const { tmuxyCli } = require('./helpers/cli');
const { waitUntil } = require('./helpers/wait');

/** What the user sees of a tab: its icon slot, title and close button. */
function readTab(page, windowId) {
  return page.evaluate((id) => {
    const tab = document.querySelector(`.tab-list .tab-name[data-window-id="${id}"]`);
    if (!tab) return null;
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const icon = tab.querySelector('.tab-icon');
    const close = tab.querySelector('.tab-close');
    const mark = tab.querySelector('.tab-mark');
    const style = (el) => (el ? getComputedStyle(el) : null);
    return {
      tab: box(tab),
      label: box(tab.querySelector('.tab-name-label')),
      labelColor: style(tab.querySelector('.tab-name-label'))?.color ?? null,
      icon: box(icon),
      iconShown: style(icon)?.visibility === 'visible',
      close: box(close),
      closeColor: style(close)?.color ?? null,
      closeShown: style(close)?.visibility === 'visible' && Number(style(close)?.opacity) === 1,
      mark: mark
        ? {
            ...box(mark),
            cls: mark.className,
            opacity: Number(style(mark).opacity),
            color: style(mark).color,
          }
        : null,
      active: tab.getAttribute('aria-selected') === 'true',
    };
  }, windowId);
}

/** The alpha of a computed colour: `rgba(r, g, b, a)`, `color(srgb r g b / a)`, else opaque. */
function alpha(color) {
  const inner = /\((.*)\)/.exec(color ?? '')?.[1] ?? '';
  if (inner.includes('/')) return Number(inner.split('/')[1]);
  const parts = inner.split(',');
  return parts.length === 4 ? Number(parts[3]) : 1;
}

/**
 * A tab with its state shown where its icon was: the mark over the icon's box,
 * the icon hidden under it, the close button still at the end, dimmed, and
 * the tab, past its title, as wide as it was at rest.
 */
function expectStateInIconSlot(t, rest) {
  expect(t.mark.opacity).toBe(1);
  expect(t.iconShown).toBe(false);
  expect(t.mark.left).toBeCloseTo(t.icon.left, 0);
  expect(t.mark.width).toBeCloseTo(t.icon.width, 0);
  expect(t.mark.right).toBeLessThanOrEqual(t.label.left);
  expect(t.mark.left).toBeGreaterThanOrEqual(t.tab.left);
  expect(t.icon.left).toBeCloseTo(rest.icon.left, 0);
  // The tab's own parts keep their room; its title is tmux's and may change.
  expect(t.tab.width - t.label.width).toBeCloseTo(rest.tab.width - rest.label.width, 0);
  expect(t.closeShown).toBe(true);
  expect(t.close.left).toBeGreaterThanOrEqual(t.label.right);
  expect(t.close.right).toBeLessThanOrEqual(t.tab.right);
  expect(t.close.width).toBeCloseTo(rest.close.width, 0);
}

describeE2E('Scenario: the close button at the end of a tab', {}, (ctx) => {
  test('dimmed at rest, lit on the tab, kept while a state takes the icon slot, and a click closes that tab only', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    await waitForShellPrompt(page);
    const first = await page.evaluate(() => window.app?.view().activeTabId);
    const firstPane = await page.evaluate(() => window.app?.view().activePaneId);
    await createWindowKeyboard(page);
    await waitForWindowCount(page, 2);
    const second = await page.evaluate(() => window.app?.view().activeTabId);
    const secondPane = await page.evaluate(() => window.app?.view().activePaneId);
    // The pointer rests on the terminal, the middle of the page.
    const restAway = async () => {
      const size =
        page.viewportSize() ??
        (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
      await page.mouse.move(size.width / 2, size.height / 2);
    };
    await restAway();

    // Both tabs, the active one too, end in the button, right of the title.
    for (const id of [first, second]) {
      const seen = await waitUntil(
        async () => {
          const t = await readTab(page, id);
          return t?.close?.width > 0 && t.closeShown && alpha(t.closeColor) < 1 ? t : null;
        },
        {
          what: `tab ${id} to show a dimmed close button`,
          saw: async () => JSON.stringify(await readTab(page, id)),
        },
      );
      expect(seen.close.left).toBeGreaterThanOrEqual(seen.label.right);
      expect(seen.close.right).toBeLessThanOrEqual(seen.tab.right);
      expect(seen.close.height).toBeLessThanOrEqual(seen.tab.height);
    }

    const restFirst = await readTab(page, first);
    const restSecond = await readTab(page, second);
    expect(restFirst.iconShown && restSecond.iconShown).toBe(true);
    expect(restFirst.mark).toBeNull();

    // The pointer on the tab, not on the button: the button's full colour.
    await page.hover(`.tab-name[data-window-id="${first}"] .tab-name-label`);
    await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return alpha(t.closeColor) > alpha(restFirst.closeColor);
      },
      {
        what: 'the close button to light up on the hovered tab',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );
    await restAway();

    // The active tab at work: the spinner where its icon was, the colour of
    // its name as the icon is, and the close button still at its end.
    tmuxyCli(['pane', 'state', 'working', secondPane]);
    const working = await waitUntil(
      async () => {
        const t = await readTab(page, second);
        return t?.active &&
          /is-working/.test(t.mark?.cls) &&
          t.mark.color === t.labelColor &&
          alpha(t.closeColor) < 1
          ? t
          : null;
      },
      {
        what: "the active tab's spinner in its icon's place, the colour of its name",
        saw: async () => JSON.stringify(await readTab(page, second)),
      },
    );
    expectStateInIconSlot(working, restSecond);
    tmuxyCli(['pane', 'state', 'idle', secondPane]);
    await waitUntil(
      async () => {
        const t = await readTab(page, second);
        return t && t.mark === null && t.iconShown ? t : null;
      },
      {
        what: "the tab's icon back once it is idle",
        saw: async () => JSON.stringify(await readTab(page, second)),
      },
    );

    // A failure on the tab you are not in: the error mark in its icon's place,
    // in its own colour, not dimmed; the pointer on the tab lights the button
    // and leaves the mark where it is.
    tmuxyCli(['pane', 'state', 'error', firstPane]);
    const failed = await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return /is-error/.test(t?.mark?.cls) ? t : null;
      },
      {
        what: 'the error mark in the icon slot',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );
    expectStateInIconSlot(failed, restFirst);
    expect(alpha(failed.mark.color)).toBe(1);
    expect(failed.mark.color).not.toBe(failed.labelColor);
    await page.hover(`.tab-name[data-window-id="${first}"] .tab-name-label`);
    await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return alpha(t.closeColor) > alpha(failed.closeColor) && t.mark?.opacity === 1;
      },
      {
        what: 'the close button lit beside the error mark',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );
    await restAway();

    // The tab you are not in, at work: its close button closes it, after
    // the question a busy close asks, and the active tab stays.
    tmuxyCli(['pane', 'state', 'working', firstPane]);
    await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return /is-working/.test(t?.mark?.cls) && t.closeShown ? t : null;
      },
      {
        what: 'the busy tab to show its spinner and its close button',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );
    await page.click(`.tab-name[data-window-id="${first}"] .tab-close`);
    await page.click('[data-testid="close-confirm"] [data-close-confirm="close"]');
    await waitForWindowCount(page, 1);
    await waitUntil(
      async () =>
        page.evaluate(
          ({ second }) => {
            const v = window.app?.view();
            return v?.activeTabId === second && v.windows.length === 1;
          },
          { second },
        ),
      { what: 'the active tab to be the one that stayed' },
    );
  }, 90000);
});
