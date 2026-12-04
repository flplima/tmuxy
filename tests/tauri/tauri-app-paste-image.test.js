/**
 * An image pasted into the desktop app, which has no HTTP server to upload
 * it to: the shell's `paste_image` command saves it, and its path lands in
 * the pane as the web build's upload puts it there. WebKitGTK's paste event
 * carries no image from the system clipboard, so there the shell reads the
 * clipboard itself (`paste_clipboard_image`).
 */

const fs = require('fs');
const { createTauriTestContext, pressKey, typeKeys } = require('./helpers/wdio-client');
const { ownClipboard } = require('./helpers/x-clipboard');
const { waitForCondition } = require('../helpers/browser');
const { ONE_PIXEL_PNG, TINY_JPEG, dispatchImagePaste } = require('../helpers/paste-image');

const ctx = createTauriTestContext();

afterEach(() => ctx.afterEachHook());

/**
 * The text of the pane's lines inside the viewport, each line as shown. A
 * long path wraps onto the next line: join them to read it whole.
 */
function shownLines(driver) {
  return driver.execute(() =>
    [...document.querySelectorAll('.pane-layout-item .terminal-line')]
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
      .map((line) => line.textContent),
  );
}

/** The last pasted screenshot's path with `suffix`, once it is on screen whole. */
async function shownScreenshotPath(driver, suffix = 'png') {
  const shown = (await shownLines(driver)).join('');
  const paths = shown.match(new RegExp(`/\\S*?screenshot-\\w+\\.${suffix}`, 'g'));
  return paths?.at(-1) ?? null;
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

test('an image on the system clipboard pastes its saved path on Ctrl+V, and text still pastes once', async () => {
  const { driver } = await ctx.setupApp();
  await (await driver.$('[role="log"]')).click();

  for (const { base64, type, suffix, reads } of [
    { base64: ONE_PIXEL_PNG, type: 'image/png', suffix: 'png', reads: 'PNG image data' },
    { base64: TINY_JPEG, type: 'image/jpeg', suffix: 'jpg', reads: 'JPEG image data' },
  ]) {
    const expected = Buffer.from(base64, 'base64');
    const release = await ownClipboard(expected, type);
    try {
      await typeKeys(driver, 'file ');
      await driver.keys(['Control', 'v']);
      let path = null;
      await waitForCondition(
        null,
        async () => {
          path = await shownScreenshotPath(driver, suffix);
          return path !== null && fs.existsSync(path) && fs.readFileSync(path).equals(expected);
        },
        15000,
        async () => `the clipboard's ${type} saved and its path in the pane (on screen: ${path})`,
      );
      await pressKey(driver, 'Enter');
      await waitForCondition(
        null,
        async () => (await shownLines(driver)).join('').includes(`${path}: ${reads}`),
        10000,
        `file to read the pasted ${type} as ${reads}`,
      );
    } finally {
      release();
    }
  }

  // A text clipboard is typed as text, once: the echo prints the marker alone.
  const release = await ownClipboard(Buffer.from('echo clip-text-pasted'), 'UTF8_STRING');
  try {
    await driver.keys(['Control', 'v']);
    await pressKey(driver, 'Enter');
    await waitForCondition(
      null,
      async () => (await shownLines(driver)).some((line) => line.trim() === 'clip-text-pasted'),
      10000,
      'the pasted echo to print its marker once',
    );
  } finally {
    release();
  }
});
