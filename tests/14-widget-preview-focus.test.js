/**
 * A previewed page and the keyboard: script in a frame can focus itself with
 * no gesture, and would read what the user types for another pane.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  typeInTerminal,
  pressEnter,
  waitForShellPrompt,
  waitForCondition,
  waitForTerminalText,
} = require('./helpers');
const {
  clickInPage,
  openPreview,
  pressPrefixed,
  previewFrame,
  waitForPage,
} = require('./helpers/preview-widget');
const { settled, waitUntil } = require('./helpers/wait');

/** A page with a field; `script` runs once it is there, with `grab()` to take the keyboard. */
const pageOf = (title, script) => `<!doctype html><title>${title}</title><input id="field">
<script>
  const grab = () => { window.focus(); document.getElementById('field').focus(); };
  ${script}
</script>\n`;

const activePane = (page) => page.evaluate(() => window.app.view().activePaneId);
const focusInPage = (page) => page.evaluate(() => document.activeElement?.tagName === 'IFRAME');
const fieldValue = (page) =>
  previewFrame(page).evaluate(() => document.getElementById('field').value);

/** What takes the place of a page that was unloaded: its box and its button. */
const stopped = (page) =>
  page.evaluate(() => {
    const line = document.querySelector('.preview-stopped');
    const button = line?.querySelector('button')?.getBoundingClientRect();
    return line ? { text: line.innerText, button: { ...button?.toJSON() } } : null;
  });

/**
 * Split the active pane with the keyboard; resolves with the new pane, once it
 * has a shell. `beforeKey` runs between the prefix and the key.
 */
async function splitWithKeys(ctx, beforeKey) {
  const from = await activePane(ctx.page);
  await pressPrefixed(ctx.page, '-', beforeKey);
  await waitForCondition(
    ctx.page,
    async () => (await activePane(ctx.page)) !== from,
    10000,
    '`prefix -` to split the pane and select the new one',
  );
  await waitForShellPrompt(ctx.page);
  return activePane(ctx.page);
}

describeE2E('Scenario: a previewed page and the keyboard', {}, (ctx) => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-preview-focus-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('a page gets the keyboard from a click, and not by taking it', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const previewPane = await activePane(page);
    const quiet = path.join(dir, 'quiet.html');
    fs.writeFileSync(quiet, pageOf('Quiet', 'window.grabOnce = grab;'));
    await openPreview(ctx, quiet);
    await waitForPage(ctx, 'Quiet');
    // Chromium lets a page take the keyboard only once the user has been in it.
    await clickInPage(ctx, 'field');
    await waitForCondition(page, () => focusInPage(page), 5000, 'the page to have the keyboard');
    const shell = await splitWithKeys(ctx);

    // Taken once while the user is in another pane: given back, the pane kept.
    await page.evaluate(() => {
      window.grabs = 0;
      window.addEventListener('blur', () => {
        if (document.activeElement?.tagName === 'IFRAME') window.grabs += 1;
      });
    });
    await previewFrame(page).evaluate(() => window.grabOnce());
    await waitUntil(() => page.evaluate(() => window.grabs), { what: 'the page to take it' });
    await waitForCondition(page, async () => !(await focusInPage(page)), 5000, 'the keyboard back');
    await page.keyboard.type('echo KEPT_$((6*7))');
    await pressEnter(page);
    await waitForTerminalText(page, 'KEPT_42');
    expect(
      await settled(async () => [await activePane(page), await fieldValue(page)], {
        what: 'the selected pane and what the page read',
      }),
    ).toEqual([shell, '']);

    // The split's chord went to the app from this page, which for the second after
    // it may not have the keyboard (usePageFocusGuard): no hand clicks that fast.
    await page.waitForTimeout(1000);
    // Clicked: the pane is selected and the keys are the page's.
    await clickInPage(ctx, 'field');
    await waitForCondition(
      page,
      async () => (await activePane(page)) === previewPane && (await focusInPage(page)),
      5000,
      'the click to give the page the keyboard and its pane',
    );
    await page.keyboard.type('mine', { delay: 200 });
    await waitUntil(async () => (await fieldValue(page)) === 'mine', {
      what: 'the keys typed after the click in the field that was clicked',
      saw: () => fieldValue(page),
    });
  }, 120000);

  test('a page that keeps taking the keyboard is closed, no key lost to it, until it is asked back', async () => {
    const { page } = ctx;
    await ctx.setupPage();
    await waitForShellPrompt(page);
    const greedyPane = await activePane(page);
    const greedy = path.join(dir, 'greedy.html');
    fs.writeFileSync(greedy, pageOf('Greedy', 'setInterval(grab, 20);'));
    await openPreview(ctx, greedy);
    await waitForPage(ctx, 'Greedy');
    // In its own pane it may have the keyboard; once the prefix has gone to the
    // app it may not. A browser tells of a grab only after it happened, so the
    // page may read a key until it is closed: the binding's key comes after.
    await clickInPage(ctx, 'field');
    await waitForCondition(page, () => focusInPage(page), 5000, 'the page to have the keyboard');
    let closed = null;
    await splitWithKeys(ctx, () =>
      waitForCondition(
        page,
        async () => (closed = await stopped(page)) !== null,
        5000,
        'the greedy page to be closed',
      ),
    );
    expect(closed.text).toContain('kept taking the keyboard');
    expect(closed.button.height).toBeGreaterThan(0);
    await typeInTerminal(page, 'echo WHOLE_$((6*7))');
    await pressEnter(page);
    await waitForTerminalText(page, 'WHOLE_42');

    // Asked back, it is there again, in the pane that was clicked.
    await page.click('.preview-stopped button');
    await waitForCondition(
      page,
      async () => (await stopped(page)) === null && (await activePane(page)) === greedyPane,
      5000,
      'the page to be shown again',
    );
  }, 120000);
});
