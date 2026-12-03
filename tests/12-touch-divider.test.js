/**
 * The handle along the top of the phone's bottom sheet, by a finger
 * (components/phone/PhoneDivider.tsx, domain/phoneSplit.ts). Dragged down it
 * zooms the terminal — the panes, their headers and tmux's status line as one
 * picture, from the top-left corner — as far as the sheet gives room, and the
 * zoom is kept for the next load. Dragged back up it settles on the
 * terminal's own size; up past that, the sheet rises over the tab strip, the
 * terminal and the keys, which keep their size and fade to dark, to the top
 * of the screen; down again, it goes back under the keys and the strip's
 * tabs take a tap again. The key row is on the terminal's background. The
 * terminal's cursor is covered with the terminal; the side pane's, which is
 * on the sheet, stays.
 *
 * Every assertion but the colours is about what is on screen.
 */

const { PHONE, phoneContext, drag, boxOf, waitForPhoneGrid } = require('./helpers/phone');
const { describeE2E, waitForCondition } = require('./helpers');
const { tmuxWindow } = require('./helpers/tmux-read');
const { settled } = require('./helpers/wait');

/** The strip's tabs on screen, each with whether a finger on it would reach it or the sheet. */
const stripTabs = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.phone-tab-strip .tab-name[data-window-id]')].map((el) => {
      const r = el.getBoundingClientRect();
      const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      const hit = document.elementFromPoint(at.x, at.y);
      return {
        ...at,
        id: el.dataset.windowId,
        active: el.getAttribute('aria-selected') === 'true',
        reached: el.contains(hit),
        covered: hit?.closest('.phone-lower') != null,
      };
    }),
  );

/**
 * The cursor holding the keyboard under `scope`: whether it is drawn, and what
 * is on top at its centre. The overlay takes no pointer, so for the length of
 * the hit test its block does, and `elementFromPoint` answers in paint order.
 */
const cursorAt = (page, scope) =>
  page.evaluate((sel) => {
    const anchor = document.querySelector(`${sel} .terminal-cursor`);
    const shape = document.querySelector('.smooth-cursor-shape');
    if (!anchor) return { drawn: false, onTop: null };
    const r = anchor.getBoundingClientRect();
    shape.style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    shape.style.pointerEvents = '';
    const onTop = hit === shape ? 'cursor' : hit?.closest('.phone-lower') ? 'sheet' : 'other';
    return {
      drawn: document.querySelector('.smooth-cursor').style.opacity === '1',
      onTop,
    };
  }, scope);

/** What the split draws: the handle, the picture, the keys, the sheet. */
const splitState = (page) =>
  page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      bar: box('[data-testid="phone-divider"]'),
      grid: box('.phone-pty .pane-container'),
      line: box('.phone-pty .tmux-status-bar'),
      top: box('[data-testid="phone-top"]'),
      keys: box('.key-row'),
      lower: box('.phone-lower'),
      tabs: box('.phone-tabs'),
      strip: box('[data-testid="phone-tab-strip"]'),
      stripFade: Number(
        getComputedStyle(document.querySelector('.phone-tab-strip .statusbar-inner')).opacity,
      ),
      fade: Number(getComputedStyle(document.querySelector('[data-testid="phone-top"]')).opacity),
    };
  });

describeE2E(
  'Phone width (390px) with a touchscreen: the bottom sheet under the keys',
  { context: phoneContext(PHONE) },
  (ctx) => {
    test('a drag down zooms the terminal as one picture and is kept for the next load; back up it settles; up past it raises the sheet over the tab strip and the fading terminal; down lowers it', async () => {
      await ctx.setupPage();
      await waitForPhoneGrid(ctx.page);
      const page = ctx.page;
      let state = null;
      const until = (check, what) =>
        waitForCondition(
          page,
          async () => check((state = await splitState(page))),
          10000,
          () => `${what} (last: ${JSON.stringify(state)})`,
        );
      const dragBar = async (dy) => {
        const bar = await boxOf(page, '[data-testid="phone-divider"]');
        const from = { x: bar.left + bar.width / 2, y: bar.top + bar.height / 2 };
        await drag(page, from, { x: from.x, y: from.y + dy });
      };

      // A second tab, by the strip's +, to be tapped once the sheet has gone.
      const add = await boxOf(page, '.phone-tab-strip .tab-add');
      await page.touchscreen.tap(add.left + add.width / 2, add.top + add.height / 2);
      let tabs = [];
      await waitForCondition(
        page,
        async () => {
          tabs = await stripTabs(page);
          return tabs.length === 2 && tabs[1].active && /^@\d+$/.test(tabs[1].id);
        },
        15000,
        () => `a second tab, current (last: ${JSON.stringify(tabs)})`,
      );
      await waitForPhoneGrid(page);

      // The key row is on the terminal's own background, black in the default theme.
      const colours = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--term-background)';
        document.querySelector('.app-container').appendChild(probe);
        const terminal = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return {
          terminal,
          keys: getComputedStyle(document.querySelector('.key-row')).backgroundColor,
        };
      });
      expect(colours).toEqual({ terminal: 'rgb(0, 0, 0)', keys: 'rgb(0, 0, 0)' });

      // 0. At rest: the terminal at its own size, the sheet and its handle
      //    right under the keys, the tab bar right under the handle.
      const rest = await splitState(page);
      expect(rest.bar.top).toBeCloseTo(rest.keys.bottom, 0);
      expect(rest.tabs.top).toBeCloseTo(rest.bar.bottom, 0);
      const zoomOf = (s) => s.grid.height / rest.grid.height;

      // 1. Down 150px: the picture grows by the height dragged, from its
      //    top-left corner, tmux's line at the grid's scale; the keys under it,
      //    the bottom view 150px shorter.
      await dragBar(150);
      await until((s) => zoomOf(s) > 1.3 && s.bar.top > rest.bar.top + 140, 'the drag to zoom');
      const zoomed = state;
      const zoom = zoomOf(zoomed);
      expect(zoomed.grid.left).toBeCloseTo(rest.grid.left, 0);
      expect(zoomed.grid.top).toBeCloseTo(rest.grid.top, 0);
      expect(zoomed.line.height).toBeCloseTo(rest.line.height * zoom, 0);
      expect(zoomed.keys.top).toBeGreaterThanOrEqual(zoomed.line.bottom - 1);
      expect(zoomed.lower.height).toBeCloseTo(
        rest.lower.height - (zoomed.bar.top - rest.bar.top),
        0,
      );

      // 2. Kept for the next load: the same zoom, the bar where it was left.
      await page.reload();
      await waitForPhoneGrid(page);
      await until(
        (s) =>
          Math.abs(s.grid.height - zoomed.grid.height) < 1 &&
          Math.abs(s.bar.top - zoomed.bar.top) < 1,
        'the zoom kept',
      );

      // 3. Back up a little past where it started: the terminal at its own
      //    size, the sheet back where it rests (a lift that short goes back).
      await dragBar(-(zoomed.bar.top - rest.bar.top) - 10);
      await until(
        (s) =>
          Math.abs(s.grid.height - rest.grid.height) < 1 && Math.abs(s.bar.top - rest.bar.top) < 1,
        'the own size',
      );

      // 4. Up from its own size: the sheet rises over the tab strip, the
      //    terminal and the keys, which keep their size and fade out, to the
      //    top of the screen (no safe-area inset here). A finger where a tab
      //    was reaches the sheet, and tmux is told of no new size.
      const cells = () => {
        const { width, height } = tmuxWindow(tabs[1].id);
        return { width, height };
      };
      const sized = cells();
      // The release above is still easing the sheet home when its boxes first
      // read as at rest, and a finger down then can miss the handle.
      await settled(() => splitState(page), { what: 'the split at rest' });
      let cursor = null;
      const cursorOnTop = (scope, onTop) =>
        waitForCondition(
          page,
          async () => {
            cursor = await cursorAt(page, scope);
            return cursor.drawn && cursor.onTop === onTop;
          },
          10000,
          () => `${onTop} on top of the ${scope} cursor (last: ${JSON.stringify(cursor)})`,
        );
      // The probe sees the cursor while nothing is over the terminal.
      await cursorOnTop('.phone-pty', 'cursor');
      await dragBar(-300);
      await until(
        (s) => s.fade === 0 && s.stripFade === 0 && Math.abs(s.lower.top) < 1,
        'the sheet over the page and the strip',
      );
      expect(rest.strip.top).toBeCloseTo(0, 0);
      const under = await settled(() => stripTabs(page), { what: "the strip's tabs" });
      expect(under.map((t) => t.covered)).toEqual([true, true]);
      expect(cells()).toEqual(sized);
      expect(state.top.height).toBeCloseTo(rest.top.height, 0);
      expect(state.grid.height).toBeCloseTo(rest.grid.height, 0);
      expect(state.bar.top).toBeCloseTo(state.lower.top, 0);
      expect(state.lower.bottom).toBeCloseTo(PHONE.height, 0);
      expect(state.tabs.top).toBeCloseTo(state.bar.bottom, 0);
      // The terminal's cursor is covered with it.
      await cursorOnTop('.phone-pty', 'sheet');

      // 5. Down again: back under the keys, the page as at rest, and a tap on
      //    the first tab switches to it.
      await dragBar(300);
      await until(
        (s) => s.fade === 1 && s.stripFade === 1 && Math.abs(s.lower.top - rest.lower.top) < 1,
        'the sheet back under the keys',
      );
      expect(state.grid.height).toBeCloseTo(rest.grid.height, 0);
      expect(state.keys.top).toBeCloseTo(rest.keys.top, 0);
      expect(cells()).toEqual(sized);
      const [first] = await settled(() => stripTabs(page), { what: "the strip's tabs" });
      expect(first.reached).toBe(true);
      await cursorOnTop('.phone-pty', 'cursor');
      await page.touchscreen.tap(first.x, first.y);
      await waitForCondition(
        page,
        async () => (await stripTabs(page))[0].active,
        15000,
        'the first tab, tapped, current',
      );

      // 6. The side pane's cursor lives on the sheet: with the keyboard there,
      //    a raised sheet shows it.
      const tapCentre = async (selector) => {
        await page.waitForSelector(selector);
        const box = await settled(() => boxOf(page, selector), { what: selector });
        await page.touchscreen.tap(box.left + box.width / 2, box.top + box.height / 2);
      };
      await tapCentre('.phone-tab:last-child');
      await tapCentre('[data-testid="phone-dock"] .pane-content');
      await cursorOnTop('[data-testid="phone-dock"]', 'cursor');
      await settled(() => splitState(page), { what: 'the split with the side pane' });
      await dragBar(-300);
      await until((s) => s.fade === 0 && Math.abs(s.lower.top) < 1, 'the sheet raised again');
      await cursorOnTop('[data-testid="phone-dock"]', 'cursor');
    }, 120000);
  },
);
