/**
 * A widget pane's marker lines (`__TMUXY_WIDGET__:preview`, `__FILE__:…`,
 * `__REV__:…`) are how its script tells the app what to draw; no frame ever
 * shows them to the user as terminal text. Every frame the page draws while
 * a preview opens is read, from before the command is typed until the
 * widget is drawn (A22 in docs/INVARIANTS.md). The command line typed is
 * seen in those frames too, which is what says the frames are read at all.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { describeE2E, waitForShellPrompt, waitForCondition } = require('./helpers');
const { activePreview, openPreview, watchDrawnText } = require('./helpers/preview-widget');

const MARKER = '__TMUXY_';

/**
 * Open `file` with `tmuxy open` while every frame is read, until `drawn` says
 * the widget is up: the frames that showed a marker, and whether any showed
 * the command line, which names the file's folder.
 */
async function openWatched(ctx, file, drawn, what) {
  const typed = path.basename(path.dirname(file));
  const stop = await watchDrawnText(ctx.page, [MARKER, typed]);
  await openPreview(ctx, file);
  let shown = null;
  await waitForCondition(
    ctx.page,
    async () => drawn((shown = await activePreview(ctx.page))),
    30000,
    () => `${what} (${JSON.stringify(shown)})`,
  );
  const { seen } = await stop();
  return { marker: seen[MARKER], typed: seen[typed].length > 0 };
}

describeE2E('Scenario: a preview opens with no frame of its marker lines', {}, (ctx) => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-marker-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('no frame of a preview opening shows its marker lines, for a document or a page', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);

    const doc = path.join(dir, 'doc.md');
    fs.writeFileSync(doc, '# Marker Free\n\nBody text.\n');
    const asDoc = await openWatched(
      ctx,
      doc,
      (shown) => shown.heading === 'Marker Free',
      'the document drawn',
    );
    expect(asDoc).toEqual({ marker: [], typed: true });

    await ctx.page.keyboard.press('Control+c');
    await waitForCondition(
      ctx.page,
      async () => !(await activePreview(ctx.page)).widget,
      15000,
      'the preview to close',
    );
    await waitForShellPrompt(ctx.page);

    const site = path.join(dir, 'site.html');
    fs.writeFileSync(site, '<!doctype html><title>Marker Page</title><h1>Page</h1>\n');
    const asPage = await openWatched(
      ctx,
      site,
      (shown) => shown.frame?.box?.height > 0 && shown.frame.title === 'Marker Page',
      'the page in its frame',
    );
    expect(asPage).toEqual({ marker: [], typed: true });
  });
});
