/**
 * Every tab ends in a close button: dimmed at rest, its full colour while the
 * pointer is on the tab. While the tab has a state (working, an error), its
 * state mark holds that slot instead, and the pointer on the tab brings the
 * button back. A click on it closes that tab, not the one you are in.
 */

const { describeE2E, waitForShellPrompt, waitForWindowCount } = require('./helpers');
const { createWindowKeyboard } = require('./helpers/window-ops');
const { tmuxyCli } = require('./helpers/cli');
const { waitUntil } = require('./helpers/wait');

/** What the user sees of a tab's title and its end slot. */
function readTab(page, windowId) {
  return page.evaluate((id) => {
    const tab = document.querySelector(`.tab-list .tab-name[data-window-id="${id}"]`);
    if (!tab) return null;
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const slot = tab.querySelector('.tab-end');
    const close = slot?.querySelector('.tab-close');
    const mark = slot?.querySelector('.tab-mark');
    const style = (el) => (el ? getComputedStyle(el) : null);
    return {
      tab: box(tab),
      label: box(tab.querySelector('.tab-name-label')),
      labelColor: style(tab.querySelector('.tab-name-label'))?.color ?? null,
      slot: box(slot),
      close: box(close),
      closeColor: style(close)?.color ?? null,
      closeOpacity: Number(style(close)?.opacity ?? 0),
      state: slot?.getAttribute('data-state') ?? null,
      mark: mark
        ? { cls: mark.className, opacity: Number(style(mark).opacity), color: style(mark).color }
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

describeE2E('Scenario: the close button at the end of a tab', {}, (ctx) => {
  test('dimmed at rest, lit on the tab, replaced by the state, and a click closes that tab only', async () => {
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
          return t?.close?.width > 0 && t.closeOpacity === 1 && alpha(t.closeColor) < 1 ? t : null;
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

    // The pointer on the tab, not on the button: the button's full colour.
    const rest = await readTab(page, first);
    await page.hover(`.tab-name[data-window-id="${first}"] .tab-name-label`);
    await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return alpha(t.closeColor) > alpha(rest.closeColor);
      },
      {
        what: 'the close button to light up on the hovered tab',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );
    await restAway();

    // The active tab's busy spinner is the colour of the tab's name, not the
    // dim of a resting close button.
    tmuxyCli(['pane', 'state', 'working', secondPane]);
    await waitUntil(
      async () => {
        const t = await readTab(page, second);
        return (
          t?.active &&
          t.state === 'working' &&
          t.mark.opacity === 1 &&
          t.mark.color === t.labelColor &&
          t.mark.color !== rest.closeColor
        );
      },
      {
        what: "the active tab's spinner in the colour of its name",
        saw: async () => JSON.stringify([rest.closeColor, await readTab(page, second)]),
      },
    );
    tmuxyCli(['pane', 'state', 'idle', secondPane]);

    // A state takes the slot, in the same room; the pointer brings the button back.
    tmuxyCli(['pane', 'state', 'error', firstPane]);
    const marked = await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return t?.state === 'error' &&
          /is-error/.test(t.mark?.cls) &&
          t.mark.opacity === 1 &&
          t.closeOpacity === 0
          ? t
          : null;
      },
      {
        what: 'the error mark in the close slot',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );
    // A failure is not dimmed: it has to be seen.
    expect(alpha(marked.mark.color)).toBe(1);
    expect(marked.mark.color).not.toBe(rest.closeColor);
    expect(marked.slot.width).toBeCloseTo(rest.slot.width, 0);
    expect(marked.tab.width).toBeCloseTo(rest.tab.width, 0);
    await page.hover(`.tab-name[data-window-id="${first}"] .tab-name-label`);
    await waitUntil(
      async () => {
        const t = await readTab(page, first);
        return t.closeOpacity === 1 && t.mark?.opacity === 0;
      },
      {
        what: 'the close button back over the mark',
        saw: async () => JSON.stringify(await readTab(page, first)),
      },
    );

    // A click on the inactive tab's button closes it; the active tab stays.
    await page.click(`.tab-name[data-window-id="${first}"] .tab-close`);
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
