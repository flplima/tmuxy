/**
 * The send question (`tmuxy pane send -t`) as the E2E suites drive it: two
 * shells side by side, a command typed into one, the question drawn over the
 * other.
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
 * The question drawn over a pane, once it is really on screen: in the DOM is
 * not enough — an overlay clipped to nothing is an unanswerable question.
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
      if (seen?.text && seen.text.width >= 40 && seen.text.height >= 20) return seen;
      if (seen) why = `its text is ${seen.text?.width}x${seen.text?.height} — not readable`;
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
  twoShells,
};
