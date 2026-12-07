/**
 * Layout & Navigation E2E Tests (Pane Mirror)
 *
 * The two primitives a plugin draws one pane inside another with
 * (docs/PLUGIN-API.md, Mirrors and hidden windows): it parks a pane in a
 * window tagged `@tmuxy-window-type hidden`, sized as it likes, and tags a
 * stand-in pane in the tab `@tmuxy-pane-mirror <pane>`. The plugin's tmux
 * work runs through run-shell, as a plugin's script does
 * (`tmuxRunAsOperator`). The test then uses the app as a user does: it
 * looks at the stand-in, types into it and resizes it.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  waitForCondition,
  waitForTerminalText,
  typeInTerminal,
  pressEnter,
  waitForShellPrompt,
  tmuxRunAsOperator,
  TMUXY_CLI,
} = require('./helpers');
const { waitUntil } = require('./helpers/wait');
const { tmuxExec } = require('./helpers/tmux-socket');
const { tmuxPane } = require('./helpers/tmux-read');

/** P's box and the drawing in it, as the page lays them out. */
function mirrorBoxes(page, standIn) {
  return page.evaluate((id) => {
    const box = document.querySelector(`[data-pane-id="${id}"][data-mirror-of]`);
    const grid = box?.querySelector('.pane-mirror-grid');
    const line = box?.querySelector('[role="log"] .terminal-line');
    if (!box || !grid || !line) return null;
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
    };
    return {
      box: rect(box),
      grid: rect(grid),
      line: rect(line),
      scale: Number(box.dataset.mirrorScale),
    };
  }, standIn);
}

/** The height of one row of an ordinary pane's terminal. */
function plainRowHeight(page, paneId) {
  return page.evaluate((id) => {
    const line = document.querySelector(
      `.pane-wrapper[data-pane-id="${id}"]:not(.pane-mirror) [role="log"] .terminal-line`,
    );
    return line ? line.getBoundingClientRect().height : 0;
  }, paneId);
}

const inside = (inner, outer) =>
  inner.left >= outer.left - 0.5 &&
  inner.top >= outer.top - 0.5 &&
  inner.right <= outer.right + 0.5 &&
  inner.bottom <= outer.bottom + 0.5;

describeE2E('Scenario: a stand-in pane draws a hidden pane, scaled down', {}, (ctx) => {
  test('the hidden window is no tab → the stand-in shows the source smaller, inside its box → keys reach the source → a resize keeps it inside', async () => {
    await ctx.setupPage();
    const { page } = ctx;
    await waitForShellPrompt(page);
    const shell = await page.evaluate(() => window.app.view().activePaneId);
    const stamp = Date.now();

    // The source's program: a marker line, then whatever is typed, echoed.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-e2e-mirror-'));
    const program = path.join(dir, 'source.sh');
    fs.writeFileSync(program, `printf 'MIRROR_SOURCE_${stamp}\\n'\nexec cat\n`);

    // What the plugin does: the source in a window of its own, tagged hidden
    // and sized twice the slot, in one command list so nothing sizes it as a
    // tab first; a stand-in beside the shell; the stand-in tagged.
    const source = tmuxRunAsOperator(`splitw -d -t ${shell} -P -F '#{pane_id}' "bash ${program}"`);
    expect(source).toMatch(/^%\d+$/);
    tmuxRunAsOperator(
      `breakp -d -s ${source} \\; set -w -t ${source} @tmuxy-window-type hidden \\; resizew -t ${source} -x 160 -y 48`,
    );
    const standIn = tmuxRunAsOperator(`splitw -h -d -t ${shell} -P -F '#{pane_id}' "sleep 100000"`);
    expect(standIn).toMatch(/^%\d+$/);
    tmuxRunAsOperator(`set -p -t ${standIn} @tmuxy-pane-mirror ${source}`);

    // 1. The stand-in draws the source; the source's window is no tab.
    await waitForTerminalText(page, `MIRROR_SOURCE_${stamp}`, 20000, {
      scope: `[data-pane-id="${standIn}"][data-mirror-of="${source}"]`,
    });
    await waitUntil(
      async () => (await page.$$eval('.tab-name:not(.tab-add)', (tabs) => tabs.length)) === 1,
      { what: 'one tab in the strip, the hidden window not among them' },
    );
    expect(tmuxPane(source).width).toBe(160);

    // 2. Visibly smaller, and all of it inside the stand-in's box.
    const drawn = await mirrorBoxes(page, standIn);
    expect(drawn).not.toBeNull();
    expect(drawn.scale).toBeLessThan(1);
    expect(inside(drawn.grid, drawn.box)).toBe(true);
    const full = await plainRowHeight(page, shell);
    expect(full).toBeGreaterThan(0);
    expect(drawn.line.height).toBeLessThan(full * 0.75);

    // 3. The stand-in made active the way a plugin does it, from tmux, with no
    //    click: the hidden input is marked with the stand-in, and its text
    //    reaches the source all the same.
    tmuxRunAsOperator(`selectp -t ${standIn}`);
    await waitUntil(
      async () =>
        (await page.evaluate(() => document.activeElement?.dataset?.keyboardTarget)) === standIn,
      { what: 'the hidden input marked with the stand-in' },
    );
    await page.keyboard.type(`untouched_${stamp}`, { delay: 20 });
    await pressEnter(page);
    await waitUntil(
      async () => tmuxExec(`capture-pane -p -t ${source}`).includes(`untouched_${stamp}`),
      { what: 'text typed with no click in the source' },
    );

    // 4. Typed into the stand-in after a click, the keys reach the source.
    await typeInTerminal(page, `typed_${stamp}`, {
      target: `[data-pane-id="${standIn}"] [role="log"]`,
    });
    await pressEnter(page);
    await waitForTerminalText(page, `typed_${stamp}`, 15000, {
      scope: `[data-pane-id="${standIn}"][data-mirror-of="${source}"]`,
    });
    expect(tmuxExec(`capture-pane -p -t ${source}`)).toContain(`typed_${stamp}`);
    await waitUntil(
      async () => (await page.evaluate(() => window.app.view().activePaneId)) === standIn,
      { what: 'the stand-in to stay the active pane' },
    );
    expect(tmuxPane(source).width).toBe(160);

    // 5. The shell beside it grown, the stand-in narrowed: the drawing
    //    shrinks with it and stays inside.
    await typeInTerminal(page, `${TMUXY_CLI} pane resize -R 30`, {
      target: `[data-pane-id="${shell}"] [role="log"]`,
    });
    await pressEnter(page);
    await waitForCondition(
      page,
      async () => {
        const now = await mirrorBoxes(page, standIn);
        return now !== null && now.scale < drawn.scale;
      },
      15000,
      'the drawing to shrink with the stand-in',
    );
    const narrowed = await mirrorBoxes(page, standIn);
    expect(inside(narrowed.grid, narrowed.box)).toBe(true);
    expect(tmuxPane(source).width).toBe(160);

    // 6. The tag unset: the stand-in is itself again.
    tmuxRunAsOperator(`set -pu -t ${standIn} @tmuxy-pane-mirror`);
    await waitForCondition(
      page,
      async () => (await mirrorBoxes(page, standIn)) === null,
      15000,
      'the stand-in to draw itself',
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
