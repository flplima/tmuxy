/**
 * Pane Group Operations
 *
 * Helpers for interacting with pane groups (tabbed panes).
 */

const { waitForCondition } = require('./browser');

/**
 * Click "Add Pane to Group" via the pane menu (the header's icon) on the active pane header
 */
async function clickPaneGroupAdd(page) {
  // The icon of the pane the user is ON. A group's header is divided between
  // its members and each carries its own icon, so "the first one in the
  // document" is some other member's menu.
  const menuBtn =
    (await page.$('.pane-tab.pane-tab-selected .pane-tab-face-menu')) ||
    (await page.$('.pane-active .pane-header-icon-menu')) ||
    (await page.$('.pane-header-icon-menu'));
  if (!menuBtn) throw new Error('Pane menu icon not found');
  await menuBtn.click();
  // waitForSelector's `state: 'visible'` is itself the wait for the menu to
  // open, so the beat before it only delayed the first poll.
  const addItem = await page.waitForSelector('[role="menuitem"] >> text=Add Pane to Group', {
    state: 'visible',
    timeout: 5000,
  });
  if (!addItem) throw new Error('"Add Pane to Group" menu item not found');
  const before = await getGroupTabCount(page);
  await addItem.click();
  await waitForCondition(
    page,
    async () => (await getGroupTabCount(page)) > before,
    8000,
    `group tab count to rise above ${before}`,
  );
}

/**
 * Get the number of tabs in the pane group (0 if not grouped)
 * If there are multiple panes, returns the tab count of the first grouped pane found
 */
async function getGroupTabCount(page) {
  return await page.evaluate(() => {
    // Find pane-tabs-rows that have more than 1 tab (grouped)
    const tabRows = document.querySelectorAll('.pane-tabs');
    for (const row of tabRows) {
      const tabs = row.querySelectorAll('.pane-tab');
      if (tabs.length > 1) {
        return tabs.length; // Return the first grouped pane's tab count
      }
    }
    return 0; // No grouped panes
  });
}

/**
 * Click a group tab by index (0-based)
 */
async function clickGroupTab(page, index) {
  // Use Playwright's native click for better React event handling
  const tabs = await page.$$('.pane-tabs .pane-tab');
  if (index >= tabs.length)
    throw new Error(`Group tab at index ${index} not found (${tabs.length} tabs)`);
  await tabs[index].click();
  // The selected tab moving is what the click is for, and it is readable.
  await waitForCondition(
    page,
    () =>
      page.evaluate((i) => {
        const tabs = document.querySelectorAll('.pane-tabs .pane-tab');
        return tabs[i]?.classList.contains('pane-tab-selected') === true;
      }, index),
    8000,
    `group tab ${index} to become selected`,
  );
}

/**
 * Close a group tab by index (0-based) via right-click context menu
 */
async function clickGroupTabClose(page, index) {
  const tabs = await page.$$('.pane-tabs .pane-tab');
  if (index >= tabs.length)
    throw new Error(`Group tab at index ${index} not found (${tabs.length} tabs)`);
  await tabs[index].click({ button: 'right' });
  // Wait for a visible "Close Pane" menu item
  const closeItem = await page.waitForSelector('[role="menuitem"] >> text=Close Pane', {
    state: 'visible',
    timeout: 5000,
  });
  if (!closeItem) throw new Error('Close Pane menu item not found in context menu');
  const before = await getGroupTabCount(page);
  await closeItem.click();
  await waitForCondition(
    page,
    async () => (await getGroupTabCount(page)) < before,
    8000,
    `group tab count to fall below ${before}`,
  );
}

/**
 * Wait for a specific number of group tabs to appear in a grouped pane
 * For single pane: waits for that pane to have expectedCount tabs
 * For multiple panes: waits for any grouped pane to have expectedCount tabs
 */
async function waitForGroupTabs(page, expectedCount, timeout = 30000) {
  try {
    await page.waitForFunction(
      (count) => {
        const tabRows = document.querySelectorAll('.pane-tabs');
        for (const row of tabRows) {
          const tabs = row.querySelectorAll('.pane-tab');
          if (tabs.length === count) {
            return true;
          }
        }
        return false;
      },
      expectedCount,
      { timeout, polling: 100 },
    );
    return true;
  } catch {
    const actual = await getGroupTabCount(page);
    throw new Error(`Expected ${expectedCount} group tabs, found ${actual} (timeout ${timeout}ms)`);
  }
}

/**
 * Check if any pane header is in grouped mode (has multiple tabs)
 */
async function isHeaderGrouped(page) {
  return await page.evaluate(() => {
    // Check if any pane-tabs-row has more than 1 tab
    const tabRows = document.querySelectorAll('.pane-tabs');
    for (const row of tabRows) {
      if (row.querySelectorAll('.pane-tab').length > 1) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Get info about group tabs (title, active/selected state)
 */
async function getGroupTabInfo(page) {
  return await page.evaluate(() => {
    // The member a switch parked is drawn as an inert copy while the next one fades in.
    const tabs = [...document.querySelectorAll('.pane-tabs .pane-tab')].filter(
      (t) => !t.closest('[inert]'),
    );
    return tabs.map((tab, index) => ({
      index,
      title: tab.querySelector('.pane-tab-title')?.textContent?.trim() || '',
      active:
        tab.classList.contains('pane-tab-active') || tab.classList.contains('pane-tab-selected'),
      // What the title is actually DRAWN in: the group's member showing is the
      // one wearing the theme's accent, and the parked ones must not be.
      color: getComputedStyle(tab.querySelector('.pane-tab-title')).color,
      // The member's share of the header, and what sits in it: its own ⋮ and
      // ✕ at the right of that share, and a darker ground when it is parked.
      width: tab.getBoundingClientRect().width,
      background: getComputedStyle(tab).backgroundColor,
      // The member's own controls as drawn: pointer targets, so read by what
      // shows on screen rather than by a role.
      controls: Array.from(tab.querySelectorAll('.pane-tab-controls > *'))
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => el.textContent.trim()),
      controlsAfterTitle: (() => {
        const controls = tab.querySelector('.pane-tab-controls');
        if (!controls) return null;
        return (
          controls.getBoundingClientRect().left >=
          tab.querySelector('.pane-tab-title').getBoundingClientRect().right - 1
        );
      })(),
    }));
  });
}

/**
 * The header's accent, as the browser computes it: the colour the active
 * pane's header title takes, which a theme may set apart from its accent.
 */
async function getHeaderAccent(page) {
  return await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--pane-header-accent)';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
}

/**
 * Record how each of `tokens`' panes is drawn, on every animation frame (what
 * is painted) and on every DOM change (each commit, painted or not, so a
 * state that lasts less than a frame on a loaded machine is still seen):
 * every element carrying the pane's id and a terminal that is on screen, its
 * effective opacity (its own times its ancestors'), and whether its terminal
 * shows its token. What `stopMemberSampler` classifies.
 * @param {Record<string, string>} tokens pane id → text only that pane shows
 */
async function startMemberSampler(page, tokens) {
  await page.evaluate((tokens) => {
    const opacity = (el) => {
      let o = 1;
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        o *= Number(getComputedStyle(n).opacity);
      }
      return o;
    };
    const frames = [];
    const sample = (source) => {
      const panes = [];
      for (const [id, token] of Object.entries(tokens)) {
        for (const el of document.querySelectorAll(
          `[data-pane-id="${id}"], [data-leaving-pane="${id}"]`,
        )) {
          if (!el.querySelector('[role="log"]')) continue;
          const box = el.getBoundingClientRect();
          const drawn =
            box.width > 0 && box.height > 0 && el.checkVisibility({ visibilityProperty: true });
          if (!drawn) continue;
          const rows = [...el.querySelectorAll('[role="log"] .terminal-line')];
          panes.push({
            id,
            opacity: Math.round(opacity(el) * 100) / 100,
            showsToken: rows.some((r) => (r.textContent || '').includes(token)),
          });
        }
      }
      frames.push({ t: Math.round(performance.now()), source, panes });
    };
    const loop = () => {
      sample('frame');
      window.__memberSampler.raf = requestAnimationFrame(loop);
    };
    const observer = new MutationObserver(() => sample('commit'));
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    window.__memberSampler = { frames, observer, raf: requestAnimationFrame(loop) };
  }, tokens);
}

/**
 * Stop the sampler once a painted frame has shown `target` with its text,
 * fully faded in, so the recording always holds the switch from its first
 * commit to its end, however late the frames come on a loaded machine.
 * Throws, naming the switch by `label`, when a sample drew a member without its
 * text (at any opacity: the fade makes it visible within a frame or two, so
 * its grid has to be full from the first commit that puts it on screen), or
 * when a painted frame had no member covering the group's slot.
 */
async function stopMemberSampler(page, target, label) {
  await waitForCondition(
    page,
    () =>
      page.evaluate(
        (id) =>
          window.__memberSampler.frames.some(
            (f) =>
              f.source === 'frame' &&
              f.panes.some((p) => p.id === id && p.showsToken && p.opacity > 0.95),
          ),
        target,
      ),
    10000,
    `a painted frame showing ${target} with its text`,
  );
  const frames = await page.evaluate(() => {
    const s = window.__memberSampler;
    cancelAnimationFrame(s.raf);
    s.observer.disconnect();
    delete window.__memberSampler;
    return s.frames;
  });
  const t0 = frames[0].t;
  const fail = (what, bad) => {
    const span = `${bad[0].t - t0}ms to ${bad[bad.length - 1].t - t0}ms after the switch`;
    throw new Error(
      `${label}: ${bad.length} of ${frames.length} samples ${what}, from ${span}: ` +
        JSON.stringify(bad.slice(0, 3)),
    );
  };
  const blank = frames.filter((f) => f.panes.some((p) => !p.showsToken));
  if (blank.length > 0) fail('drew a member without its text', blank);
  const bare = frames.filter(
    (f) => f.source === 'frame' && 1 - f.panes.reduce((gap, p) => gap * (1 - p.opacity), 1) < 0.95,
  );
  if (bare.length > 0) fail("let the window show through the group's slot", bare);
}

module.exports = {
  clickPaneGroupAdd,
  getGroupTabCount,
  clickGroupTab,
  clickGroupTabClose,
  waitForGroupTabs,
  isHeaderGrouped,
  getGroupTabInfo,
  getHeaderAccent,
  startMemberSampler,
  stopMemberSampler,
};
