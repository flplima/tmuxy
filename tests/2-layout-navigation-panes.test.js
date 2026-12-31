/**
 * Layout & Navigation E2E Tests (Marked Pane & Split After Tab Switch)
 */

const {
  describeE2E,
  delay,
  runCommand,
  waitForPaneCount,
  waitForWindowCount,
  splitPaneKeyboard,
  navigatePaneKeyboard,
  sendPrefixCommand,
  createWindowKeyboard,
  nextWindowKeyboard,
  waitForLayoutSettled,
  waitForCondition,
} = require('./helpers/layout-helpers');
const { TMUXY_CLI, typeInTerminal, pressEnter, waitForShellPrompt } = require('./helpers');

// ==================== Scenario 4d: Marked pane ====================

describeE2E('Scenario 4d: Marked pane', {}, (ctx) => {
  // tmux's marked pane (`select-pane -m`) used to be invisible in tmuxy. It now
  // travels on the wire as `#{pane_marked}` and says so three ways: MARKED at
  // the right of the pane's header, an outline on the pane, and a wash of the
  // theme's accent over its content — so it reads from across the screen and
  // not only by a 1px edge. The context menu can swap another pane with it,
  // and clearing the mark (`select-pane -M`) removes all of it.
  test('prefix m flags the pane → swap with marked from the menu → prefix M clears [nightly]', async () => {
    await ctx.setupPage();

    await splitPaneKeyboard(ctx.page, 'vertical');
    await waitForPaneCount(ctx.page, 2);
    const paneOrder = () => ctx.session.query("list-panes -F '#{pane_id} #{pane_left}'");
    const markedInTmux = async () => {
      const out = await ctx.session.query("list-panes -F '#{pane_id} #{pane_marked}'");
      return String(out)
        .split('\n')
        .filter((l) => l.endsWith(' 1'))
        .map((l) => l.split(' ')[0]);
    };
    const markedInUi = () =>
      ctx.page.evaluate(() => {
        const badge = document.querySelector('[data-testid="pane-header-mark"]');
        const box = badge?.getBoundingClientRect();
        const marked = document.querySelector('.pane-layout-item.pane-marked');
        const content = marked?.querySelector('.pane-content');
        // The wash is a pseudo-element, so it is read off the computed style
        // rather than found in the DOM.
        const wash = content ? getComputedStyle(content, '::after') : null;
        return {
          state: [...document.querySelectorAll('.pane-layout-item.pane-marked')].map(
            (el) => el.dataset.paneId,
          ),
          flags: document.querySelectorAll('[data-testid="pane-header-mark"]').length,
          outlined: document.querySelectorAll('.pane-layout-item.pane-marked').length,
          // Spelled out, and really drawn — a badge with no box says nothing.
          badgeText: badge?.textContent?.trim() ?? null,
          badgeVisible: Boolean(box && box.width > 20 && box.height > 5),
          // ...and on the RIGHT of its header, past its title.
          badgeRightOfTitle: Boolean(
            box &&
            box.left >
              (badge
                .closest('.pane-header')
                ?.querySelector('.pane-tab-title')
                ?.getBoundingClientRect().right ?? Infinity),
          ),
          washOpacity: wash ? Number(wash.opacity) : null,
          washColor: wash ? wash.backgroundColor : null,
        };
      });

    // Step 1: mark the active (right) pane.
    const rightPane = await ctx.page.evaluate(() => window.app?.view().activePaneId);
    await sendPrefixCommand(ctx.page, 'm');
    await waitForCondition(
      ctx.page,
      async () => (await markedInUi()).state.join() === rightPane,
      8000,
      'the marked flag to reach the UI',
    );
    expect(await markedInTmux()).toEqual([rightPane]);
    const ui = await markedInUi();
    expect(ui.flags).toBe(1);
    expect(ui.outlined).toBe(1);
    expect(ui.badgeText).toMatch(/^MARKED/);
    expect(ui.badgeVisible).toBe(true);
    expect(ui.badgeRightOfTitle).toBe(true);
    // The wash is faint on purpose — it marks the pane, it does not take it
    // over — and it is the theme's accent, not a hardcoded colour.
    expect(ui.washOpacity).toBeGreaterThan(0);
    expect(ui.washOpacity).toBeLessThan(0.25);
    const accent = await ctx.page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--theme-accent').trim(),
    );
    expect(accent).not.toBe('');
    expect(ui.washColor).not.toBe('rgba(0, 0, 0, 0)');

    // Step 2: from the OTHER pane's context menu, swap it with the marked pane.
    const orderBefore = String(await paneOrder());
    await navigatePaneKeyboard(ctx.page, 'left');
    const leftPane = await ctx.page.evaluate(() => window.app?.view().activePaneId);
    expect(leftPane).not.toBe(rightPane);
    // The pane menu lives behind the header's icon button (a right-click on the
    // content opens the text-selection menu instead).
    await ctx.page.click(`.pane-container [data-pane-id="${leftPane}"] .pane-header-icon-menu`);
    await ctx.page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
    const swapItem = await ctx.page.$('[role="menuitem"]:has-text("Swap with Marked Pane")');
    expect(swapItem).not.toBeNull();
    await swapItem.click();
    await waitForCondition(
      ctx.page,
      async () => String(await paneOrder()) !== orderBefore,
      8000,
      'swap-pane with the marked pane to reorder the panes',
    );

    // Step 3: prefix M clears the mark everywhere.
    await sendPrefixCommand(ctx.page, 'M', { shift: true });
    await waitForCondition(
      ctx.page,
      async () => (await markedInUi()).state.length === 0,
      8000,
      'the mark to clear in the UI',
    );
    expect(await markedInTmux()).toEqual([]);
    const cleared = await markedInUi();
    expect(cleared.flags).toBe(0);
    expect(cleared.outlined).toBe(0);
  }, 120000);
});

// ==================== Scenario 4e: A change made from a shell ====================

describeE2E('Scenario 4e: A mark set from a shell', {}, (ctx) => {
  // The CLI in a shell pane talks to tmux on a client of its own, so the
  // monitor never sees the command, and tmux announces no mark. The monitor's
  // subscription polls `#{pane_marked}` once a second: the mark shows in about
  // a second, where it used to wait for the next event or the idle heartbeat
  // (10 s of quiet, then every 15 s). Five seconds tells the two apart on a
  // slow runner too.
  test('tmuxy run select-pane -m in a shell marks the pane within a second or so, -M clears it', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    const pane = await ctx.page.evaluate(() => window.app?.view().activePaneId);
    const markedInUi = () =>
      ctx.page.evaluate(() =>
        [...document.querySelectorAll('.pane-layout-item.pane-marked')].map((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 0 && box.height > 0 ? el.dataset.paneId : null;
        }),
      );
    const typedAndShown = async (flag, wanted, what) => {
      await typeInTerminal(ctx.page, `${TMUXY_CLI} run select-pane ${flag} -t "$TMUX_PANE"`);
      const typed = Date.now();
      await pressEnter(ctx.page);
      await waitForCondition(
        ctx.page,
        async () => (await markedInUi()).join() === wanted,
        5000,
        what,
      );
      return Date.now() - typed;
    };

    expect(await markedInUi()).toEqual([]);
    const markedAfter = await typedAndShown('-m', pane, 'the mark set from the shell to show');
    const clearedAfter = await typedAndShown('-M', '', 'the mark cleared from the shell to go');
    expect(markedAfter).toBeLessThan(5000);
    expect(clearedAfter).toBeLessThan(5000);
  }, 60000);
});

// ==================== Scenario 4b: Split right after a tab switch ====================

describeE2E('Scenario 4b: Split right after a tab switch', {}, (ctx) => {
  // The tab switch is optimistic: the client is on the new tab before tmux is.
  // A split fired in that gap used to land in the tab the user just LEFT,
  // because the binding was pinned with `select-pane` only, which never changes
  // tmux's current window. Every binding is now pinned to the visible window
  // too, so the split must follow the eye every time.
  test('prefix % immediately after ctrl+N / tab click / prefix n always splits the visible tab', async () => {
    await ctx.setupPage();

    await createWindowKeyboard(ctx.page);
    await waitForWindowCount(ctx.page, 2);

    const panesByWindow = async () => {
      const counts = {};
      const out = await ctx.session.query("list-panes -s -F '#{window_id}'");
      for (const line of String(out).split('\n')) {
        if (line) counts[line] = (counts[line] || 0) + 1;
      }
      return counts;
    };
    const visibleWindow = () => ctx.page.evaluate(() => window.app?.view().activeTabId);

    // The two tabs' tmux indices, for the ctrl+<digit> root bindings.
    const indices = (await ctx.session.getWindowInfo())
      .filter((w) => w.type === 'tab')
      .map((w) => w.index);
    const ctrlDigit = async (digit) => {
      await ctx.page.keyboard.down('Control');
      await ctx.page.keyboard.press(String(digit));
      await ctx.page.keyboard.up('Control');
    };
    const switches = [
      () => ctrlDigit(indices[0]),
      () => ctrlDigit(indices[1]),
      () => ctx.page.click('.tab-name:nth-child(1)'),
      () => ctx.page.click('.tab-name:nth-child(2)'),
      () => nextWindowKeyboard(ctx.page),
      () => nextWindowKeyboard(ctx.page),
    ];
    for (let i = 0; i < switches.length; i++) {
      const before = await panesByWindow();
      await switches[i]();
      // No settling delay on purpose: this is the race.
      await sendPrefixCommand(ctx.page, i % 2 === 0 ? '%' : '"', { shift: true });
      const shown = await visibleWindow();
      await waitForCondition(
        ctx.page,
        async () => ((await panesByWindow())[shown] || 0) === (before[shown] || 0) + 1,
        8000,
        `iteration ${i}: the new pane to be in the visible window ${shown}`,
      );
      const after = await panesByWindow();
      for (const win of Object.keys(after)) {
        if (win !== shown) {
          expect({ iteration: i, window: win, panes: after[win] }).toEqual({
            iteration: i,
            window: win,
            panes: before[win] || 0,
          });
        }
      }
    }
  }, 120000);
});

// ==================== Scenario 4g: Numbered jumps ====================

describeE2E('Scenario 4g: Numbered jump hints', {}, (ctx) => {
  /** The jump numbers drawn on screen, by kind: only those with a box count. */
  const hintsShown = (page, kind) =>
    page.evaluate(
      (kind) =>
        [...document.querySelectorAll(`.jump-hint-${kind}`)]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.width > 4 && box.height > 4 && getComputedStyle(el).display !== 'none';
          })
          .map((el) => el.textContent),
      kind,
    );
  const activePane = (page) => page.evaluate(() => window.app?.view().activePaneId);
  const leftPane = (page) =>
    page.evaluate(() => {
      const items = [...document.querySelectorAll('.pane-layout-item[data-pane-id]')].filter(
        (el) => el.getBoundingClientRect().width > 0,
      );
      items.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      return items[0]?.dataset.paneId ?? null;
    });

  test('holding ctrl numbers the tabs → ctrl+alt numbers the panes → ctrl+alt+1 jumps to the first pane → letting go hides them', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await createWindowKeyboard(page);
    await waitForWindowCount(page, 2);
    await splitPaneKeyboard(page, 'vertical');
    await waitForPaneCount(page, 2);
    await waitForLayoutSettled(page);
    const first = await leftPane(page);
    expect(await activePane(page)).not.toBe(first);

    // Nothing is shown until the chord is held.
    expect(await hintsShown(page, 'tab')).toEqual([]);

    await page.keyboard.down('Control');
    await waitForCondition(
      page,
      async () => (await hintsShown(page, 'tab')).includes('2'),
      5000,
      'holding ctrl to number the tabs',
    );
    expect(await hintsShown(page, 'pane')).toEqual([]);

    await page.keyboard.down('Alt');
    await waitForCondition(
      page,
      async () => (await hintsShown(page, 'pane')).sort().join() === '1,2',
      5000,
      'ctrl+alt to number the two panes',
    );
    expect(await hintsShown(page, 'tab')).toEqual([]);

    await page.keyboard.press('Digit1');
    await waitForCondition(
      page,
      async () => (await activePane(page)) === first,
      5000,
      'ctrl+alt+1 to select the left pane',
    );
    // A jump made under the hints keeps them up.
    expect((await hintsShown(page, 'pane')).length).toBe(2);

    await page.keyboard.up('Alt');
    await page.keyboard.up('Control');
    await waitForCondition(
      page,
      async () =>
        (await hintsShown(page, 'tab')).length === 0 &&
        (await hintsShown(page, 'pane')).length === 0,
      5000,
      'letting go to hide the numbers',
    );
  }, 90000);
});
