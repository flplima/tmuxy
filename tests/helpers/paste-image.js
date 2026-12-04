/** Images pasted into or dropped on the browser, and their paths appearing in a pane. */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { waitForCondition } = require('./browser');
const { runRect } = require('./selection-drag');

const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

/** A 2×2 red JPEG. */
const TINY_JPEG =
  '/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACBQUFxQXGxsbGxsbIB4gISEhICAgICEhISQkJCoqKiQkJCEhJCQoKCoqLi8uKysqKy8vMjIyPDw5OUZGSFZWZ//EAEwAAQEAAAAAAAAAAAAAAAAAAAAGAQEBAAAAAAAAAAAAAAAAAAAGBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAIAAgMBIgACEQADEQD/2gAMAwEAAhEDEQA/AIsATX9//9k=';

/**
 * Run `body` with a file of each image's bytes, for the pane's shell to
 * compare what was uploaded against; the files go when it is done.
 */
async function withExpectedFiles(images, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmuxy-test-paste-'));
  try {
    const files = images.map(({ base64 }, index) => {
      const file = path.join(dir, `expected-${index}`);
      fs.writeFileSync(file, Buffer.from(base64, 'base64'));
      return file;
    });
    await body(files);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * In the page: a paste of image files, in order, into whatever holds the
 * focus. Run by Playwright's `evaluate` and WebDriver's `execute` alike.
 */
function dispatchImagePaste(files) {
  const clipboardData = new DataTransfer();
  for (const { base64, type } of files) {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    clipboardData.items.add(new File([bytes], 'image', { type }));
  }
  document.activeElement.dispatchEvent(
    new ClipboardEvent('paste', { bubbles: true, clipboardData }),
  );
}

/** A browser paste of image files, in order, into whatever holds the focus. */
async function pasteImages(page, images) {
  await page.evaluate(dispatchImagePaste, images);
}

/** A browser paste of one PNG, given as base64. */
async function pastePng(page, base64) {
  await pasteImages(page, [{ base64, type: 'image/png' }]);
}

/**
 * A drag of files from outside the browser, driven through the browser's own
 * input pipeline: it does the hit testing and dispatches the drag events, and
 * a drop the page does not take is its to open. `files` are paths on disk;
 * `type` is `dragEnter`, `dragOver`, `drop` or `dragCancel`.
 */
async function fileDrag(page, files) {
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files, dragOperationsMask: 1 };
  return (type, { x, y }) => cdp.send('Input.dispatchDragEvent', { type, x, y, data });
}

/** The text of the lines on screen inside `selector`, joined so a wrapped path reads whole. */
async function shownText(page, selector) {
  return await page.evaluate(
    (sel) =>
      [...document.querySelectorAll(`${sel} .terminal-line`)]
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
        .join(''),
    selector,
  );
}

/**
 * Wait for a JPEG's path then a PNG's, a space between, to be on screen. Read
 * across the lines inside the viewport: a long path wraps onto the next one.
 */
async function shownJpegAndPngPaths(page) {
  await waitForCondition(
    page,
    () =>
      shownText(page, '.pane-layout-item').then((shown) =>
        /screenshot-\w+\.jpg \S*screenshot-\w+\.png/.test(shown),
      ),
    10000,
    'the JPEG path then the PNG path to appear in the terminal',
  );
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

module.exports = {
  ONE_PIXEL_PNG,
  TINY_JPEG,
  withExpectedFiles,
  dispatchImagePaste,
  pasteImages,
  pastePng,
  fileDrag,
  shownText,
  shownScreenshotPath,
  shownJpegAndPngPaths,
};
