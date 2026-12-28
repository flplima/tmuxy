/**
 * The send question (`tmuxy pane send -t`) as the E2E suites drive it: two
 * shells side by side, a command typed into one, the question drawn over the
 * other, and the moments the page draws it and lets it take keys.
 */

const { waitForCondition } = require('./browser');
const { typeInTerminal, pressEnter } = require('./keyboard');
const { waitForShellPrompt, splitPaneKeyboard, waitForPaneCount } = require('./pane-ops');
const { tmuxPane, tmuxPanes } = require('./tmux-read');

/** The pane that holds the keyboard, and the other pane of the tab. */
async function panesOfTab(page) {
  const here = await page.evaluate(() => window.app.view().activePaneId);
  const inTab = tmuxPanes(tmuxPane(here).windowId);
  return { here, there: inTab.find((p) => p.id !== here)?.id ?? null };
}

/** Run a command line in a pane, giving it the keyboard first. */
async function typeCommand(page, paneId, line) {
  await typeInTerminal(page, line, { target: `[data-pane-id="${paneId}"] [role="log"]` });
  await pressEnter(page);
}

/** What a pane's terminal shows. */
async function screenOf(page, paneId) {
  return page.evaluate(
    (id) => document.querySelector(`[data-pane-id="${id}"] [role="log"]`)?.textContent ?? '',
    paneId,
  );
}

/**
 * The question drawn over a pane, once it is really on screen and answers
 * keys: in the DOM is not enough — an overlay clipped to nothing is an
 * unanswerable question, and for its first moments a send question takes no
 * Enter (`data-ask-armed`), which a user who reads it never sees.
 */
async function waitForAskOverlay(page, paneId, sendingPaneId, timeout = 20000) {
  let why = 'it never appeared';
  return waitForCondition(
    page,
    async () => {
      const seen = await page.evaluate((id) => {
        const el = document.querySelector(`[data-pane-ask="${id}"]`);
        if (!el) return null;
        const box = (sel) => {
          const r = el.querySelector(sel)?.getBoundingClientRect();
          return r ? { top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
        };
        const pane = el.getBoundingClientRect();
        return {
          selected: el.getAttribute('data-ask-selected'),
          armed: el.getAttribute('data-ask-armed'),
          questions: [...el.querySelectorAll('.ask-overlay-question')].map((q) => q.textContent),
          caller: el.querySelector('.ask-overlay-caller')?.textContent ?? '',
          pane: { top: pane.top, bottom: pane.bottom },
          text: box('.ask-overlay-text'),
          answers: box('.ask-overlay-choices'),
          block: box('.ask-overlay-command-block'),
          // Whether the question's scrim can blur: the pane is focused or
          // not, and the opacity its content is drawn at.
          focused: el.closest('.pane-active') !== null,
          contentOpacity: getComputedStyle(el.closest('.pane-content')).opacity,
          blur: getComputedStyle(el.querySelector('.ask-overlay-scrim')).backdropFilter,
        };
      }, paneId);
      const readable = seen?.text && seen.text.width >= 40 && seen.text.height >= 20;
      if (readable && seen.armed === 'true') return seen;
      if (readable) why = 'it never took keys';
      else if (seen) why = `its text is ${seen.text?.width}x${seen.text?.height} — not readable`;
      return null;
    },
    timeout,
    // The sending pane's own screen is the only place that says WHY: a CLI
    // that refused the arguments, a shell that never found it, a question
    // still waiting on a sync. Without it the failure is just "nothing
    // appeared".
    async () =>
      `the ask overlay on ${paneId} to be visible (${why}). ` +
      `The sending pane (${sendingPaneId}) shows: ${JSON.stringify((await screenOf(page, sendingPaneId)).slice(-600))}`,
  );
}

/**
 * Start watching for the question on `paneId` from inside the page, so the
 * moment it is drawn and the moment it takes keys are the page's own, with
 * no polling gap: every Enter keydown is stamped too.
 */
async function watchAskArming(page, paneId) {
  await page.evaluate((id) => {
    const seen = { insertedAt: null, armedAt: null, firstArmed: null, enters: [] };
    window.__askArming = seen;
    const look = () => {
      const el = document.querySelector(`[data-pane-ask="${id}"]`);
      if (!el) return;
      const now = performance.now();
      if (seen.insertedAt === null) {
        seen.insertedAt = now;
        seen.firstArmed = el.getAttribute('data-ask-armed');
      }
      if (seen.armedAt === null && el.getAttribute('data-ask-armed') === 'true') seen.armedAt = now;
    };
    look();
    new MutationObserver(look).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-ask-armed'],
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter') seen.enters.push({ at: performance.now(), repeat: e.repeat });
      },
      true,
    );
  }, paneId);
}

/** What `watchAskArming` saw, once the question is in the DOM. */
async function askArming(page) {
  await waitForCondition(
    page,
    () => page.evaluate(() => window.__askArming?.insertedAt !== null),
    20000,
    'the question to be drawn',
  );
  return page.evaluate(() => window.__askArming);
}

/** An Enter as a key held down sends it: a keydown the browser marks `repeat`. */
async function heldEnter(page) {
  const cdp = await page.context().newCDPSession(page);
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', autoRepeat: true, ...key });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  await cdp.detach();
}

async function waitForNoAskOverlay(page, paneId) {
  await waitForCondition(
    page,
    () => page.evaluate((id) => document.querySelector(`[data-pane-ask="${id}"]`) === null, paneId),
    15000,
    'the answered question to leave the screen',
  );
}

/** Two shells side by side in a fresh page, the keyboard in the first. */
async function twoShells(ctx) {
  await ctx.setupPage();
  await waitForShellPrompt(ctx.page);
  await splitPaneKeyboard(ctx.page, 'horizontal');
  await waitForPaneCount(ctx.page, 2);
  await waitForShellPrompt(ctx.page);
  const panes = await panesOfTab(ctx.page);
  expect(panes.there).toBeTruthy();
  expect(panes.here).not.toBe(panes.there);
  return panes;
}

module.exports = {
  panesOfTab,
  typeCommand,
  screenOf,
  waitForAskOverlay,
  waitForNoAskOverlay,
  watchAskArming,
  askArming,
  heldEnter,
  twoShells,
};
