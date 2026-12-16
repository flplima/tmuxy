/**
 * tmux's own `prefix x` is `confirm-before kill-pane`: a y/n prompt. Sent to
 * tmux, that prompt would open on the app's control client, which has no
 * keyboard to answer it, and tmux holds every later command from the app
 * behind it. So the app asks the question itself, in its close dialog, and
 * tmux only ever gets the kill.
 */

const {
  describeE2E,
  waitForPaneCount,
  splitPaneKeyboard,
  waitForCondition,
} = require('./helpers/layout-helpers');
const { sendPrefixCommand } = require('./helpers/keyboard');
const { tmuxyCli } = require('./helpers/cli');
const { settled } = require('./helpers/wait');

/** The close dialog as drawn: its box and question, or null when it is not on screen. */
function closeDialog(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="close-confirm"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    return { text: el.textContent, top: r.top, bottom: r.bottom };
  });
}

function waitForDialog(page, shown, what) {
  return waitForCondition(
    page,
    async () => ((await closeDialog(page)) !== null) === shown,
    10000,
    what,
  );
}

describeE2E('Scenario 4i: prefix x asks in the app, not in tmux', {}, (ctx) => {
  test('prefix x asks, and still asks after an update from tmux → Escape keeps the pane and the app still drives tmux → prefix x, Enter closes it', async () => {
    await ctx.setupPage();
    const { page } = ctx;
    await splitPaneKeyboard(page, 'vertical');
    await waitForPaneCount(page, 2);

    await sendPrefixCommand(page, 'x');
    await waitForDialog(page, true, 'the close question after prefix x');
    const dialog = await closeDialog(page);
    expect(dialog.text).toContain('Close this pane?');
    const viewport = page.viewportSize();
    expect(dialog.top).toBeGreaterThanOrEqual(0);
    expect(dialog.bottom).toBeLessThanOrEqual(viewport.height);

    // An update from tmux while it is asked (the tab renamed) leaves it up.
    // Run as from the pane on screen: with no pane, tmux picks the session.
    const shown = await page.evaluate(() => window.app.view().activePaneId);
    tmuxyCli(['tab', 'rename', 'asked'], { TMUX_PANE: shown });
    await waitForCondition(
      page,
      () => page.evaluate(() => document.querySelector('.tab-list')?.textContent.includes('asked')),
      10000,
      'the renamed tab',
    );
    const kept = await settled(async () => (await closeDialog(page)) !== null, {
      what: 'the close question after the update',
      stableFor: 1000,
    });
    expect(kept).toBe(true);

    await page.keyboard.press('Escape');
    await waitForDialog(page, false, 'the question to go after Escape');
    await waitForPaneCount(page, 2);

    // A prompt left open in tmux would hold this split forever.
    await splitPaneKeyboard(page, 'horizontal');
    await waitForPaneCount(page, 3);

    await sendPrefixCommand(page, 'x');
    await waitForDialog(page, true, 'the close question again');
    await page.keyboard.press('Enter');
    await waitForPaneCount(page, 2);
    await waitForDialog(page, false, 'the question to go after Enter');
  }, 60000);
});
