/**
 * Layout & Navigation E2E Tests (Pane groups by a Shift drag)
 *
 * With Shift held a drag is about the group: a pane dragged anywhere onto
 * another joins it, a ghost of its new tab splitting that pane's header
 * first; a parked member dragged out by its tab leaves beside the pane it is
 * dropped on, a ghost of its pane on the half it will take. The plain drag
 * (no Shift) is `2-layout-navigation-group-drag.test.js`'s.
 */

const {
  afterFrames,
  describeE2E,
  waitForPaneCount,
  splitPaneKeyboard,
  clickPaneGroupAdd,
  waitForGroupTabs,
  assertLayoutInvariants,
  waitForCondition,
} = require('./helpers/layout-helpers');
const { tmuxPanes } = require('./helpers/tmux-read');
const { settled } = require('./helpers/wait');
const { dragSelect, runCommand, selectedText, shownRunRect } = require('./helpers');

describeE2E('Scenario 5c: Join and leave a pane group by a Shift drag', {}, (ctx) => {
  /** A visible element's box, or null when it is not drawn. */
  const boxOf = (selector) =>
    ctx.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const visible = r.width > 0 && r.height > 0 && Number(getComputedStyle(el).opacity) > 0.05;
      return visible ? { ...r.toJSON(), x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, selector);

  const waitForBox = (selector, what) =>
    waitForCondition(ctx.page, async () => (await boxOf(selector)) !== null, 5000, what).then(() =>
      boxOf(selector),
    );

  const waitGone = (selector, what) =>
    waitForCondition(ctx.page, async () => (await boxOf(selector)) === null, 5000, what);

  /** The panes laid out in the tab on screen. */
  const visiblePanes = () => ctx.page.evaluate(() => window.app.view().visiblePaneIds);

  const option = (paneId, name) =>
    ctx.session.runCommand(`show-options -pqv -t ${paneId} ${name}`).trim();

  /** Press at `from`, hold Shift, cross the drag threshold and go to `to`. */
  const shiftDrag = async (from, to) => {
    const page = ctx.page;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    // The press is taken in its handler and the drag listens from the frame after.
    await afterFrames(page, 2);
    await page.keyboard.down('Shift');
    await page.mouse.move(from.x + 12, from.y + 1);
    await waitForBox('.pane-drag-chip', 'the chip with the dragged title to follow the pointer');
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await afterFrames(page, 2);
  };

  const release = async () => {
    await ctx.page.mouse.up();
    await ctx.page.keyboard.up('Shift');
  };

  test('Shift-drag a pane onto another: a ghost tab splits its header, off it the ghost goes, dropped it joins; Shift-drag the member out: a ghost pane on the half, dropped it lands there [nightly]', async () => {
    await ctx.setupPage();
    const page = ctx.page;

    await splitPaneKeyboard(page, 'vertical');
    await waitForPaneCount(page, 2);
    const [left, right] = tmuxPanes(await page.evaluate(() => window.app.view().activeTabId))
      .sort((a, b) => a.left - b.left)
      .map((p) => p.id);
    const pane = (id) => `.pane-layout-item[data-pane-id="${id}"]`;

    // 1. The right pane, Shift-dragged by its header onto the middle of the left one.
    const rightHeader = await boxOf(`${pane(right)} .pane-header`);
    const leftBox = await boxOf(pane(left));
    await shiftDrag(rightHeader, { x: leftBox.x, y: leftBox.y });
    const ghostTab = await waitForBox(
      `${pane(left)} .pane-header [data-ghost-tab="${right}"]`,
      'a ghost of the new tab in the left pane’s header',
    );
    const ownTab = await boxOf(`${pane(left)} .pane-tab[data-pane-tab="${left}"]`);
    // The header is split in two: its own tab on the left, the ghost on the right, equal.
    expect(Math.abs(ghostTab.width - ownTab.width)).toBeLessThanOrEqual(2);
    expect(ghostTab.left).toBeGreaterThanOrEqual(ownTab.right - 2);
    expect(ghostTab.top).toBeGreaterThanOrEqual(leftBox.top - 1);
    expect(ghostTab.bottom).toBeLessThanOrEqual(leftBox.top + 40);
    // The pane it would join is lit.
    const cue = await waitForBox(`[data-join-cue="${left}"]`, 'the left pane to be lit');
    expect(Math.abs(cue.width - leftBox.width)).toBeLessThanOrEqual(2);

    // 2. Moved off (back onto its own pane), the ghost goes and the header is whole again.
    await page.mouse.move(rightHeader.x, rightHeader.y + 80, { steps: 4 });
    await waitGone(`[data-ghost-tab="${right}"]`, 'the ghost tab to go once off the pane');
    await waitGone(`[data-join-cue="${left}"]`, 'the cue to go once off the pane');
    await waitGone(`${pane(left)} .pane-tabs-group`, 'the left pane’s header to be whole again');
    // No swap happened on the way: Shift drags never swap.
    const leftEdge = () => boxOf(pane(left)).then((b) => b && Math.round(b.left));
    expect(await settled(leftEdge, { what: 'the left pane’s left edge' })).toBe(
      Math.round(leftBox.left),
    );

    // 3. Back onto it and released: the right pane joins the left one's group.
    await page.mouse.move(leftBox.x, leftBox.y, { steps: 4 });
    await waitForBox(`[data-ghost-tab="${right}"]`, 'the ghost tab back over the left pane');
    await release();
    await waitForGroupTabs(page, 2);
    await waitForCondition(
      page,
      async () => (await visiblePanes()).length === 1,
      15000,
      async () => `${right} to join the group (panes ${await visiblePanes()})`,
    );
    expect(option(right, '@tmuxy-group-id')).not.toBe('');
    expect(option(right, '@tmuxy-group-id')).toBe(option(left, '@tmuxy-group-id'));
    // Its tab is where its ghost was: the second half of the header, which
    // now spans the whole pane the join gave the group.
    await waitForBox(`.pane-tab[data-pane-tab="${right}"]`, 'the joined pane’s tab in the header');
    const share = (tab, box) => (tab.left - box.left) / box.width;
    const joinedShare = await settled(
      async () => {
        const [tab, box] = await Promise.all([
          boxOf(`.pane-tab[data-pane-tab="${right}"]`),
          boxOf(pane(left)),
        ]);
        return tab && box ? Math.round(share(tab, box) * 100) / 100 : null;
      },
      { what: 'the joined tab’s place in the group’s header' },
    );
    expect(Math.abs(joinedShare - share(ghostTab, leftBox))).toBeLessThanOrEqual(0.02);
    await waitGone('.pane-group-joining', 'the joined pane to finish folding into its tab');

    // 4. The parked member's tab, Shift-dragged onto the right part of the group's pane.
    const group = await boxOf(pane(left));
    const tab = await boxOf(`.pane-tab[data-pane-tab="${right}"]`);
    const rightPart = { x: group.left + group.width * 0.8, y: group.y };
    await shiftDrag(tab, rightPart);
    const ghost = await waitForBox(
      `[data-leave-ghost="${right}"]`,
      'a ghost of the member’s pane on the half it would take',
    );
    expect(ghost.left).toBeGreaterThan(group.x - 20);
    expect(Math.abs(ghost.right - group.right)).toBeLessThanOrEqual(20);
    expect(Math.abs(ghost.height - group.height)).toBeLessThanOrEqual(20);
    // Its header carries the member's title; its own tab is an empty, faint place.
    await waitForBox(`[data-leave-ghost="${right}"] .pane-tab-title`, 'the ghost’s header title');
    await waitForBox(`.pane-tab-placeholder[data-pane-tab="${right}"]`, 'its tab, faint');
    await waitGone(
      `.pane-tab-placeholder[data-pane-tab="${right}"] .pane-tab-title`,
      'its tab to be empty while the ghost carries its title',
    );

    // 5. Moved off every pane, the ghost goes and the tab is whole; back, it returns.
    await page.mouse.move(group.x, group.bottom + 30, { steps: 4 });
    await waitGone(`[data-leave-ghost="${right}"]`, 'the leave ghost to go once off the pane');
    await waitGone('.pane-tab-placeholder', 'the member’s tab to be whole again');
    await page.mouse.move(rightPart.x, rightPart.y, { steps: 4 });
    const shown = await waitForBox(`[data-leave-ghost="${right}"]`, 'the leave ghost back');

    // 6. Released: the member leaves and lands where its ghost was.
    await release();
    await waitForCondition(
      page,
      async () => (await visiblePanes()).length === 2,
      15000,
      async () => `${right} to leave the group (panes ${await visiblePanes()})`,
    );
    await waitGone('.pane-group-leaving', 'the member to finish opening out of its tab');
    expect(option(right, '@tmuxy-group-id')).toBe('');
    const keys = ['left', 'top', 'width', 'height'];
    const landed = await settled(
      async () => {
        const box = await boxOf(pane(right));
        return box && keys.map((k) => Math.round(box[k]));
      },
      { what: 'the member’s pane where it landed' },
    );
    expect(landed).not.toBeNull();
    // Each side more than 2px from the ghost's, with how far: none.
    const off = keys
      .map((k, i) => [k, Math.round(Math.abs(landed[i] - shown[k]))])
      .filter(([, d]) => d > 2);
    expect(Object.fromEntries(off)).toEqual({});
    await assertLayoutInvariants(page);
  }, 180000);

  test('a member Shift-dragged by its tab leaves the text selected in the pane it crosses as it was', async () => {
    await ctx.setupPage();
    const page = ctx.page;
    await clickPaneGroupAdd(page);
    await waitForGroupTabs(page, 2);
    await runCommand(page, 'seq 1000 1020', '1020');
    await dragSelect(page, await shownRunRect(page, '.pane-layout-item', '1004'));
    await waitForCondition(
      page,
      async () => (await selectedText(page)) === '1004',
      5000,
      'the drag to select 1004',
    );

    const reading = { what: 'the selected text' };

    // Shift is down before the press, which a browser reads as "select up to here".
    const tab = await boxOf('.pane-tab:not(.pane-tab-selected)');
    const body = await boxOf('.pane-layout-item .terminal-content');
    await page.keyboard.down('Shift');
    await page.mouse.move(tab.x, tab.y);
    await page.mouse.down();
    await afterFrames(page, 2);
    expect(await settled(() => selectedText(page), reading)).toBe('1004');
    // Along the header, where the pointer is outside the text, then over it.
    await page.mouse.move(tab.x - 30, tab.y, { steps: 4 });
    await waitForBox('.pane-drag-chip', 'the member to be dragged');
    await afterFrames(page, 2);
    expect(await settled(() => selectedText(page), reading)).toBe('1004');
    await page.mouse.move(body.left + 60, body.top + 160, { steps: 6 });
    await afterFrames(page, 2);
    expect(await settled(() => selectedText(page), reading)).toBe('1004');
    await release();
  }, 120000);
});
