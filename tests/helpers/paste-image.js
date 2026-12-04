/** A screenshot pasted into the browser, and its path appearing in a pane. */

const { waitForCondition } = require('./browser');
const { runRect } = require('./selection-drag');

const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

/** A browser paste of one PNG, given as base64, into whatever holds the focus. */
async function pastePng(page, base64) {
  await page.evaluate((encoded) => {
    const clipboardData = new DataTransfer();
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    clipboardData.items.add(new File([bytes], 'screenshot.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, clipboardData }),
    );
  }, base64);
}

/** Wait for the pasted screenshot's path to be on screen in a pane. */
async function shownScreenshotPath(page) {
  await waitForCondition(
    page,
    async () => {
      const run = await runRect(page, '.pane-layout-item', 'screenshot-');
      const viewport = page.viewportSize();
      return (
        run &&
        viewport &&
        run.box.left >= 0 &&
        run.box.right <= viewport.width &&
        run.box.top >= 0 &&
        run.box.bottom <= viewport.height
      );
    },
    10000,
    'the screenshot path to appear in the terminal',
  );
}

module.exports = { ONE_PIXEL_PNG, pastePng, shownScreenshotPath };
