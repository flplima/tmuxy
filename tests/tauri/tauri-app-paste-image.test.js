/**
 * An image pasted into the desktop app, which has no HTTP server to upload
 * it to: the shell's `paste_image` command saves it, and its path lands in
 * the pane as the web build's upload puts it there.
 */

const fs = require('fs');
const { createTauriTestContext } = require('./helpers/wdio-client');
const { waitForCondition } = require('../helpers/browser');
const { ONE_PIXEL_PNG, dispatchImagePaste } = require('../helpers/paste-image');

const ctx = createTauriTestContext();

afterEach(() => ctx.afterEachHook());

/**
 * The pasted screenshot's path, once it is on screen whole: read across the
 * lines inside the viewport, since a long path wraps onto the next one.
 */
function shownScreenshotPath(driver) {
  return driver.execute(() => {
    const shown = [...document.querySelectorAll('.pane-layout-item .terminal-line')]
      .filter((line) => {
        const r = line.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.left >= 0 &&
          r.top >= 0 &&
          r.right <= window.innerWidth &&
          r.bottom <= window.innerHeight
        );
      })
      .map((line) => line.textContent)
      .join('');
    return shown.match(/\/\S*screenshot-\w+\.png/)?.[0] ?? null;
  });
}

test('a PNG pasted into the desktop app is saved where the pane can read it, and its path is pasted', async () => {
  const { driver } = await ctx.setupApp();
  await (await driver.$('[role="log"]')).click();

  await driver.execute(dispatchImagePaste, [{ base64: ONE_PIXEL_PNG, type: 'image/png' }]);

  const expected = Buffer.from(ONE_PIXEL_PNG, 'base64');
  let path = null;
  await waitForCondition(
    null,
    async () => {
      path = await shownScreenshotPath(driver);
      return path !== null && fs.existsSync(path) && fs.readFileSync(path).equals(expected);
    },
    15000,
    async () => `the saved screenshot's path in the pane (on screen: ${path})`,
  );
});
