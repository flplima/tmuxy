/**
 * A page gets its data with no reload: the file `tmuxy open page.html` reads
 * its data from (beside the page, or `--data`) reaches `tmuxy.data` and
 * `tmuxy.onData` in the page's own frame, so the page's state survives
 * (docs/PLUGIN-API-PAGES.md, docs/INVARIANTS.md "page-data-live").
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  describeE2E,
  splitPaneKeyboard,
  waitForShellPrompt,
  waitForCondition,
} = require('./helpers');
const { isDeepStrictEqual } = require('util');
const { tmuxExec } = require('./helpers/tmux-socket');
const { waitUntil } = require('./helpers/wait');
const {
  activePreview,
  clickInPage,
  makeActivePaneTall,
  openPreview,
  previewFrame,
  waitForPage,
} = require('./helpers/preview-widget');

/** The most a data file may hold, in bytes. */
const DATA_MAX_BYTES = 1024 * 1024;

/**
 * A page that shows what `tmuxy.data` held when it loaded (taken in `<head>`),
 * every value `onData` gave it, and a counter a button raises. It marks itself
 * once at load, and tries to `fetch` a file beside it.
 */
const PAGE = `<!doctype html><html><head><title>Report</title>
<script>
  window.mark = Math.random();
  window.startedWith = tmuxy.data;
  window.seen = [];
  window.count = 0;
  tmuxy.onData((value) => { window.seen.push(value); window.draw(); });
  window.draw = () => {
    const text = (id, value) => { document.getElementById(id).textContent = value; };
    text('done', 'done: ' + JSON.stringify(tmuxy.data && tmuxy.data.done));
    text('first', 'first: ' + JSON.stringify(window.startedWith));
    text('count', 'count: ' + window.count);
    text('seen', 'seen: ' + window.seen.length);
  };
</script></head><body style="margin: 0; font-size: 14px">
<p id="done"></p><p id="first"></p><p id="count"></p><p id="seen"></p><p id="fetch">fetch: pending</p>
<button id="up" style="font-size: 20px; margin: 4px" onclick="window.count++; window.draw()">Up</button>
<script>
  window.draw();
  fetch('other.json').then(
    () => { document.getElementById('fetch').textContent = 'fetch: allowed'; },
    () => { document.getElementById('fetch').textContent = 'fetch: refused'; },
  );
</script></body></html>\n`;

describeE2E('Scenario: a page gets its data with no reload', {}, (ctx) => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-data-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const file = (name) => path.join(dir, name);
  const write = (name, value) =>
    fs.writeFileSync(file(name), typeof value === 'string' ? value : `${JSON.stringify(value)}\n`);

  /** What the user reads in the page's frame, drawn, as lines; null while there is none. */
  const pageText = async () => {
    const frame = previewFrame(ctx.page);
    if (!frame) return null;
    return frame
      .evaluate(() => document.body.innerText.split('\n').filter(Boolean))
      .catch(() => null);
  };

  /** Wait until the page's text holds `line`. */
  const waitForLine = (line, timeout = 30000) => {
    let text = null;
    return waitForCondition(
      ctx.page,
      async () => (text = await pageText())?.includes(line) === true,
      timeout,
      () => `the page to show "${line}" (${JSON.stringify(text)})`,
    );
  };

  /** Wait for the pane's data fingerprint (the line under the marker) to change from `before`. */
  const fingerprint = (paneId) =>
    /^__DATA__:(\S*)/m.exec(tmuxExec(`capture-pane -p -t '${paneId}'`))?.[1] ?? null;
  const waitForNewFingerprint = (paneId, before) => {
    let now = before;
    return waitForCondition(
      ctx.page,
      async () => (now = fingerprint(paneId)) !== null && now !== before,
      15000,
      () => `the data fingerprint to change from ${before} (${now})`,
    ).then(() => now);
  };

  const inPage = (fn) => previewFrame(ctx.page).evaluate(fn);

  const NO_PAGE = Symbol('no page frame');
  /** Wait until `fn`, run in the page's frame, returns `expected`. */
  const inPageIs = (fn, expected) => {
    let last;
    return waitUntil(
      async () => {
        const frame = previewFrame(ctx.page);
        last = frame ? await frame.evaluate(fn).catch(() => NO_PAGE) : NO_PAGE;
        return isDeepStrictEqual(last, expected);
      },
      {
        what: `the page to hold ${JSON.stringify(expected)}`,
        saw: () => (last === NO_PAGE ? 'no page frame' : JSON.stringify(last)),
      },
    );
  };
  /** Wait until the active pane draws one page frame. */
  const oneFrame = () =>
    waitUntil(async () => (await activePreview(ctx.page)).frames === 1, {
      what: 'one page frame in the pane',
    });

  test('a write to the data file changes the live page, and the page keeps its own state', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);

    write('report.html', PAGE);
    write('other.json', { secret: true });
    write('report.data.json', { done: 2 });
    await openPreview(ctx, file('report.html'));
    const { paneId, frame } = await waitForPage(ctx, 'Report');
    expect(frame.box.height).toBeGreaterThan(0);

    // The value is there before the page's own scripts run.
    await waitForLine('done: 2');
    await inPageIs(() => window.startedWith, { done: 2 });
    await inPageIs(() => window.seen, []);
    await waitForLine('fetch: refused');

    for (let n = 1; n <= 3; n++) {
      await clickInPage(ctx, 'up');
      await waitForLine(`count: ${n}`);
    }
    const mark = await inPage(() => window.mark);

    // A new value: the page shows it, in the same page.
    write('report.data.json', { done: 5 });
    await waitForLine('done: 5');
    await waitForLine('count: 3');
    await inPageIs(() => window.mark, mark);
    await oneFrame();

    // A broken file, a file too big, no file: each is seen by tmuxy (its
    // fingerprint changes) and none reaches the page.
    let seenPrint = fingerprint(paneId);
    write('report.data.json', '{"done":');
    seenPrint = await waitForNewFingerprint(paneId, seenPrint);
    write('report.data.json', { done: 'x'.repeat(DATA_MAX_BYTES) });
    await waitForNewFingerprint(paneId, seenPrint);
    fs.rmSync(file('report.data.json'));
    // Not "the next change": a write is not atomic, so the change seen above
    // may have been the file half written, with the whole file still to come.
    await waitUntil(async () => fingerprint(paneId) === 'missing', {
      what: 'the data fingerprint to say the file is missing',
      saw: () => fingerprint(paneId),
    });
    // The page still shows the last good value, drawn.
    await waitForLine('done: 5');
    await waitForLine('count: 3');

    // A later write that does something proves the three before did nothing.
    write('report.data.json', { done: 9 });
    await waitForLine('done: 9');
    await inPageIs(() => window.seen, [{ done: 5 }, { done: 9 }]);
    await inPageIs(() => window.count, 3);
    await inPageIs(() => window.mark, mark);
    await oneFrame();
  }, 180000);

  test('--data names a file in another folder that wins over the one beside the page, and may be written after the page opens', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);

    fs.mkdirSync(file('state'));
    write('report.html', PAGE);
    write('report.data.json', { done: 'beside' });
    const named = path.join('state', 'now.json');
    await openPreview(ctx, `--data ${file(named)} ${file('report.html')}`);
    const { paneId } = await waitForPage(ctx, 'Report');

    // The file beside the page is not read, and the named one is not there yet.
    await waitForLine('first: undefined');
    await inPageIs(() => window.startedWith, undefined);
    const mark = await inPage(() => window.mark);

    write(named, { done: 'named' });
    await waitForLine('done: "named"');
    await inPageIs(() => window.seen, [{ done: 'named' }]);

    // The file beside the page changing is no change; the named one is.
    const before = fingerprint(paneId);
    write('report.data.json', { done: 'beside again' });
    write(named, { done: 'named again' });
    await waitForLine('done: "named again"');
    expect(fingerprint(paneId)).not.toBe(before);
    await inPageIs(() => window.seen, [{ done: 'named' }, { done: 'named again' }]);
    await inPageIs(() => window.mark, mark);
  }, 180000);

  test('with --net the file beside the page is not read', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);

    write('report.html', PAGE);
    write('report.data.json', { done: 1 });
    await openPreview(ctx, `--net ${file('report.html')}`);
    await waitForPage(ctx, 'Report');
    await waitForLine('first: undefined');

    write('report.data.json', { done: 2 });
    // The page's own file still changes the page, so the watcher is alive and
    // a data file that was read would have reached it by now.
    write('report.html', PAGE.replace('<title>Report</title>', '<title>Report two</title>'));
    await waitForPage(ctx, 'Report two');
    await waitForLine('first: undefined');
    await inPageIs(() => window.startedWith, undefined);
    await inPageIs(() => window.seen, []);
    await inPageIs(() => window.tmuxy.data, undefined);
  }, 120000);

  test('a client that connects later shows the current value, and a pane of 6 rows keeps working', async () => {
    await ctx.setupPage();
    await waitForShellPrompt(ctx.page);
    await splitPaneKeyboard(ctx.page, 'horizontal');
    const paneId = await makeActivePaneTall(ctx, 6);

    write('report.html', PAGE);
    write('report.data.json', { done: 1 });
    await openPreview(ctx, file('report.html'));
    await waitForPage(ctx, 'Report');
    await waitForLine('done: 1');

    write('report.data.json', { done: 2 });
    await waitForLine('done: 2');
    await inPageIs(() => window.seen, [{ done: 2 }]);
    await waitUntil(async () => (await activePreview(ctx.page)).paneId === paneId, {
      what: 'the 6-row pane to hold the page',
    });

    // A client that connects now never saw the value change: the first page
    // it draws has the current one.
    await ctx.page.reload();
    await waitForPage(ctx, 'Report');
    await waitForLine('done: 2');
    await inPageIs(() => window.startedWith, { done: 2 });
    await inPageIs(() => window.seen, []);

    write('report.data.json', { done: 3 });
    await waitForLine('done: 3');
    await inPageIs(() => window.seen, [{ done: 3 }]);
  }, 180000);
});
