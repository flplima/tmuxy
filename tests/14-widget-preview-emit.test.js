/**
 * A page talks back: `tmuxy.emit` in a page shown with `tmuxy open` types a
 * line into its own pane, `tmuxy pane listen` hands it on, and once the
 * preview ends nothing a page says reaches the shell (docs/PLUGINS.md,
 * "Two-way pages").
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  typeInTerminal,
  pressEnter,
  splitPaneKeyboard,
  tmuxCommandKeyboard,
  waitForShellPrompt,
  waitForCondition,
  waitForTerminalText,
} = require('./helpers');
const { tmuxExec } = require('./helpers/tmux-socket');
const { tmuxyCliStream } = require('./helpers/cli');
const {
  activePreview,
  openPreview,
  pressPrefixed,
  previewFrame,
  watchDrawnText,
} = require('./helpers/preview-widget');

/**
 * The command the app sends for a line to a preview (`previewLine` in
 * `domain/commandHelpers.ts`, pinned there and in the router's tests): the
 * line staged, then pasted only inside tmux's check that the pane previews.
 */
function previewLineCommand(paneId, line) {
  const quoted = Array.from(Buffer.from(`${line}\n`), (b) =>
    /[A-Za-z0-9 ]/.test(String.fromCharCode(b))
      ? String.fromCharCode(b)
      : `\\${b.toString(8).padStart(3, '0')}`,
  ).join('');
  const buffer = `tmuxy-preview-${paneId.slice(1)}`;
  return (
    `set-buffer -b ${buffer} -- "${quoted}"\n` +
    `if-shell -F -t ${paneId} '#{==:#{@tmuxy-pane-widget},preview}' ` +
    `{ paste-buffer -d -b ${buffer} -t ${paneId} } { delete-buffer -b ${buffer} }`
  );
}

/** A mutation sent to the server as a client sends one. */
function sendCommand(page, command) {
  return page.evaluate(async (cmd) => {
    const session = new URLSearchParams(location.search).get('session') ?? 'tmuxy';
    const response = await fetch(`/commands?session=${encodeURIComponent(session)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd: 'run_tmux_command', args: { command: cmd } }),
    });
    return response.status;
  }, command);
}

/**
 * Wait for the active pane to show the page titled `title` in its frame;
 * resolves with the preview. The title arrives as the page loads, under the
 * one it replaces: it is shown once the old page's frame is gone. A key
 * pressed before that lands in the page that is leaving.
 */
async function waitForPage(ctx, title) {
  let shown = null;
  await waitForCondition(
    ctx.page,
    async () => {
      shown = await activePreview(ctx.page);
      return shown.frames === 1 && shown.frame.box.height > 0 && shown.frame.title === title;
    },
    30000,
    () => `the page titled ${title} in its frame (${JSON.stringify(shown)})`,
  );
  return shown;
}

/** Click the element `id` of the page in the active pane's frame, where the user sees it. */
async function clickInPage(ctx, id) {
  const frameBox = await (await ctx.page.$('iframe.preview-frame')).boundingBox();
  const target = await previewFrame(ctx.page).evaluate((elementId) => {
    const r = document.getElementById(elementId).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, height: r.height, bottom: r.bottom };
  }, id);
  // Drawn, and inside the frame's box: what a pane is too short to show is not there to click.
  expect(target.height).toBeGreaterThan(0);
  expect(target.bottom).toBeLessThanOrEqual(frameBox.height);
  await ctx.page.mouse.click(frameBox.x + target.x, frameBox.y + target.y);
}

/**
 * `resize-pane -y <rows>` at the tmux prompt, for the active pane, the prompt
 * opened with the keys alone: a page pane has no terminal to click first.
 * Resolves with the pane, once tmux has it that tall.
 */
async function makeActivePaneTall(ctx, rows) {
  const paneId = await ctx.session.getActivePaneId();
  await tmuxCommandKeyboard(ctx.page, `resize-pane -y ${rows}`, () => pressPrefixed(ctx.page, ':'));
  let pane = null;
  await waitForCondition(
    ctx.page,
    async () => {
      pane = (await ctx.session.getPaneInfo()).find(({ id }) => id === paneId);
      return pane?.height === rows;
    },
    10000,
    () => `pane ${paneId} to be ${rows} rows tall (${JSON.stringify(pane)})`,
  );
  return paneId;
}

describeE2E('Scenario: a page shown with tmuxy open talks back', {}, (ctx) => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-emit-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('a page talks back: tmuxy.emit types a line into its own pane for a listener, and nothing once the preview ends', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);

    // What a hostile page would like a shell to run, were the line typed
    // into one.
    const marker = path.join(dir, 'ran');
    const value = { verdict: 'approve', note: `$(touch ${marker})` };
    const line = JSON.stringify({ emit: value });
    const page = path.join(dir, 'review.html');
    fs.writeFileSync(
      page,
      `<!doctype html><html><head><title>Review</title></head><body>
<button id="approve" style="font-size: 32px; margin: 40px"
  onclick='window.sent = tmuxy.emit(${JSON.stringify(value)})'>Approve</button>
</body></html>\n`,
    );
    await openPreview(ctx, page);
    const { paneId } = await waitForPage(ctx, 'Review');

    // A plugin's handler, reading what the preview receives until it ends.
    const listener = tmuxyCliStream(['pane', 'listen', paneId, '--from-start']);

    await clickInPage(ctx, 'approve');
    await waitForCondition(
      ctx.page,
      async () => (await previewFrame(ctx.page).evaluate(() => window.sent)) === true,
      10000,
      'tmuxy.emit to hand the value to the app',
    );
    await waitForCondition(
      ctx.page,
      async () => tmuxExec(`capture-pane -p -t '${paneId}'`).includes(line),
      10000,
      () => `the line under the preview (${tmuxExec(`capture-pane -p -t '${paneId}'`)})`,
    );
    // The listener has it before the preview ends: one whose first look came
    // after the end would find no preview to read, and print nothing.
    await waitForCondition(
      ctx.page,
      async () => listener.printed().includes(line),
      10000,
      () => `the listener to print the line (${JSON.stringify(listener.printed())})`,
    );

    // Ctrl+C from inside the page ends the preview, and the listener with it.
    await ctx.page.keyboard.press('Control+c');
    await waitForCondition(
      ctx.page,
      async () => !(await activePreview(ctx.page)).widget,
      15000,
      'Ctrl+C in the page to close the preview',
    );
    await waitForShellPrompt(ctx.page);
    // Its stderr is compared too, so a listener that ended early says why.
    expect(await listener.exited).toEqual({ code: 0, stdout: `${line}\n`, stderr: '' });

    // The pane is a shell now. A page's line that arrives late, sent as the
    // app sends one, is refused by tmux and the shell reads nothing: what
    // the shell is typed next is the first thing it runs.
    expect(await sendCommand(ctx.page, previewLineCommand(paneId, line))).toBe(200);
    await typeInTerminal(ctx.page, 'echo ALIVE_$((6*7))');
    await pressEnter(ctx.page);
    await waitForTerminalText(ctx.page, 'ALIVE_42', 15000);
    expect(tmuxExec(`capture-pane -p -t '${paneId}'`)).not.toContain('"emit"');
    expect(fs.existsSync(marker)).toBe(false);
  }, 120000);

  /**
   * What a page sends is printed in its pane, under the marker lines the app
   * reads to draw the page and to learn its file changed, and a pane has
   * only so many rows. The page stays the page all the same: after more
   * lines than its pane has rows, and after the pane is made shorter still,
   * it follows its file, and no frame shows those lines as terminal text.
   */
  test('a page in a short pane stays the page however much it says, and when its pane gets shorter', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    // A stacked pair: the lower pane is the active one.
    await splitPaneKeyboard(ctx.page, 'horizontal');
    await makeActivePaneTall(ctx, 8);

    const page = path.join(dir, 'short.html');
    const titled = (title) =>
      `<!doctype html><html><head><title>${title}</title></head><body style="margin: 0">
<button id="say" style="font-size: 16px; margin: 4px"
  onclick='for (let line = 1; line <= 12; line++) window.sent = tmuxy.emit({ line })'>Say</button>
</body></html>\n`;
    fs.writeFileSync(page, titled('Short'));
    await openPreview(ctx, page);
    const { paneId } = await waitForPage(ctx, 'Short');

    const stop = await watchDrawnText(ctx.page, ['__FILE__:', '"line"']);
    await clickInPage(ctx, 'say');
    const last = JSON.stringify({ emit: { line: 12 } });
    await waitForCondition(
      ctx.page,
      async () => tmuxExec(`capture-pane -p -t '${paneId}'`).includes(last),
      15000,
      () => `the last line under the preview (${tmuxExec(`capture-pane -p -t '${paneId}'`)})`,
    );
    fs.writeFileSync(page, titled('Short, edited'));
    await waitForPage(ctx, 'Short, edited');

    // The pane made shorter is the page's own: it is still the active one.
    const shortened = await makeActivePaneTall(ctx, 5);
    expect(shortened).toBe(paneId);
    fs.writeFileSync(page, titled('Short, edited twice'));
    await waitForPage(ctx, 'Short, edited twice');

    const { frames, seen } = await stop();
    expect(frames).toBeGreaterThan(0);
    expect(seen).toEqual({ '__FILE__:': [], '"line"': [] });
  }, 120000);
});
