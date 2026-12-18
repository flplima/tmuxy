/**
 * A tap on a pane header's controls answers as a click does: a group
 * member's tab shows that member, and its ✕ closes it. The pane's own touch
 * handling (components/terminal/usePaneTouch.ts) cancels a tap's touchend,
 * so the browser sends no click of its own.
 */

const { PHONE, phoneContext, waitForPhoneGrid } = require('./helpers/phone');
const { describeE2E, waitForCondition, tmuxyCli } = require('./helpers');
const { tmuxPanes } = require('./helpers/tmux-read');
const { settled } = require('./helpers/wait');

/** The centre of the first element matching `selector`, or null when none is on screen. */
const centreOf = (page, selector) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);

/** `selector`'s centre once it holds still: a header can still be moving
 *  after the group changes, and a tap measured mid-move lands beside it. */
const restingCentreOf = (page, selector) =>
  settled(() => centreOf(page, selector), { what: `${selector} at rest` });

/** The element drawn at a point: what a tap there reaches. */
const hitAt = (page, { x, y }) =>
  page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px, py);
      return el ? [el.tagName.toLowerCase(), ...el.classList].join('.') : 'nothing';
    },
    [x, y],
  );

describeE2E(
  'Phone width (390px) with a touchscreen: the pane header',
  { context: phoneContext(PHONE) },
  (ctx) => {
    test("a tap on a group member's tab shows it, and a tap on its ✕ closes it", async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);
      const page = ctx.page;
      const shown = () => page.evaluate(() => window.app?.view().activePaneId);

      // 1. A group of two: the first pane parked, a new one shown in its place.
      const first = await shown();
      tmuxyCli(['pane', 'group', 'add', first], { TMUX_PANE: first });
      let added = null;
      await waitForCondition(
        page,
        async () => {
          added = await shown();
          const tabs = await page.evaluate(
            () => document.querySelectorAll('.pane-header [data-pane-tab]').length,
          );
          return added && added !== first && tabs === 2;
        },
        10000,
        () => `the group's two tabs, the new member shown (shown: ${added})`,
      );
      const windowId = tmuxPanes(added, { session: true }).find((p) => p.id === added).windowId;

      // 2. A tap on the first member's tab shows it.
      const tab = await restingCentreOf(page, `[data-pane-tab="${first}"] .pane-tab-title`);
      expect(tab).not.toBeNull();
      const tabHit = await hitAt(page, tab);
      await page.touchscreen.tap(tab.x, tab.y);
      let now = null;
      await waitForCondition(
        page,
        async () =>
          (now = await shown()) === first &&
          tmuxPanes(windowId).some((p) => p.id === first && p.active),
        10000,
        () => `the tapped member shown (shown: ${now}; the tap reached ${tabHit})`,
      );

      // 3. A tap on the other member's ✕ closes it.
      const close = await restingCentreOf(page, `[data-pane-tab="${added}"] .pane-header-close`);
      expect(close).not.toBeNull();
      const closeHit = await hitAt(page, close);
      await page.touchscreen.tap(close.x, close.y);
      await waitForCondition(
        page,
        async () =>
          !tmuxPanes(first, { session: true }).some((p) => p.id === added) &&
          (await shown()) === first,
        10000,
        () => `${added} closed by its ✕, ${first} still shown (the tap reached ${closeHit})`,
      );
    });
  },
);
