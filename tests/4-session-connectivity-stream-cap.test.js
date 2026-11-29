/**
 * Session & Connectivity E2E Tests (every event stream taken)
 *
 * The server serves at most so many event streams, one per open page; the
 * page past that says so, with Retry, rather than sitting on "Connecting…".
 */

const http = require('http');
const { describeE2E, TMUXY_PORT } = require('./helpers');
const { startExtraServer } = require('./helpers/extra-server');

// ==================== Scenario 22e: Every event stream taken ====================

describeE2E('Scenario 22e: A server already serving as many pages as it will', {}, (ctx) => {
  const PORT = TMUXY_PORT + 113;
  /** The server's cap on open event streams (MAX_LIVE_STREAMS in tmuxy-server). */
  const MAX_STREAMS = 32;
  let stopServer = () => {};
  const streams = [];

  /** One open `GET /events`, as a page holds it; resolves once the server answered. */
  const openStream = (session) =>
    new Promise((resolve, reject) => {
      const req = http.get(
        `http://localhost:${PORT}/events?session=${encodeURIComponent(session)}`,
        { headers: { Accept: 'text/event-stream' } },
        (res) => {
          res.on('data', () => {});
          res.on('error', () => {});
          if (res.statusCode === 200) resolve(req);
          else reject(new Error(`/events answered ${res.statusCode}`));
        },
      );
      req.on('error', () => {});
    });

  beforeAll(async () => {
    stopServer = await startExtraServer(PORT);
  }, ctx.hookTimeout);
  afterAll(async () => {
    for (const req of streams.splice(0)) req.destroy();
    await stopServer();
  });

  test('every stream taken → the page says so with Retry instead of "Connecting…" for ever → a stream let go and Retry connects', async () => {
    await ctx.setupPage();
    const session = ctx.session.name;
    for (let i = 0; i < MAX_STREAMS; i++) streams.push(await openStream(session));

    const page = await ctx.browser.newPage();
    await page.goto(`http://localhost:${PORT}/?session=${encodeURIComponent(session)}`, {
      waitUntil: 'domcontentloaded',
    });
    const verdict = page.locator('[data-testid="fatal-display"]');
    await verdict.waitFor({ state: 'visible', timeout: 20000 });
    const text = await verdict.innerText();
    expect(text).toContain('too many open event streams');
    expect(text).toContain('Close another tmuxy tab');
    const box = await verdict.locator('.connection-overlay-text').boundingBox();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);

    // Another page closes; Retry takes its slot.
    streams.pop().destroy();
    await page.getByRole('button', { name: /^retry$/i }).click();
    await page.waitForSelector('.pane-layout-item', { timeout: 20000 });
    expect(await page.locator('[data-testid="fatal-display"]').count()).toBe(0);
    await page.close();
  }, 120000);
});
