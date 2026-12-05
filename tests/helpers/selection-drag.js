/**
 * Selecting terminal text with the pointer, in the coordinates the user drags
 * through.
 *
 * A selection test has to press and release on real pixels: the browser starts
 * and ends a selection at the nearest character boundary, so a press in the
 * middle of the first letter leaves that letter out. `runRect` returns the
 * outer edges of a rendered run, and `dragSelect` sweeps between them.
 *
 * Shared by the suites that drive a browser of their own (own-browser.js) and
 * by the Chromium selection suite (1-input-interaction-clipboard.test.js).
 */

const { afterFrames, waitForCondition } = require('./browser');

/**
 * Where the last line SHOWN containing `text` is on screen, and the two x
 * positions a drag over exactly that text starts and ends at.
 *
 * `box` is the run's own rectangle — what a copy blink or a selection
 * highlight has to line up with.
 */
async function runRect(page, rootSelector, text) {
  return await page.evaluate(
    ({ sel, needle }) => {
      const root = [...document.querySelectorAll(sel)].find((el) =>
        (el.textContent || '').includes(needle),
      );
      if (!root) return null;
      const lines = [...root.querySelectorAll('.terminal-line')].filter(
        (l) => l.getBoundingClientRect().height > 0 && (l.textContent || '').includes(needle),
      );
      const line = lines[lines.length - 1];
      if (!line) return null;
      const r = line.getBoundingClientRect();
      const cellW = parseFloat(getComputedStyle(line).getPropertyValue('--cell-w'));
      const before = (line.textContent || '').indexOf(needle);
      const left = r.left + before * cellW;
      return {
        y: r.top + r.height / 2,
        // Just inside the outer edges of the first and last cell.
        first: left + 1,
        last: left + needle.length * cellW - 1,
        box: { left, right: left + needle.length * cellW, top: r.top, bottom: r.bottom },
      };
    },
    { sel: rootSelector, needle: text },
  );
}

/**
 * `runRect` once a line containing `text` is on screen WITH the shell's
 * prompt drawn below it. runCommand's text wait is met by the typed command
 * line, which merely CONTAINS the marker; the output line can still be on its
 * way — and so can the prompt after it, whose rows scroll everything measured
 * before they arrived. A drag aimed at a row measured then pressed two rows
 * too low and selected the wrong line.
 */
async function shownRunRect(page, rootSelector, text) {
  let found = null;
  await waitForCondition(
    page,
    async () => {
      const prompted = await page.evaluate(
        ({ sel, needle }) => {
          const lines = [...document.querySelectorAll(`${sel} .terminal-line`)].filter(
            (l) => l.getBoundingClientRect().height > 0,
          );
          const at = lines.findIndex((l) => (l.textContent || '').includes(needle));
          return at >= 0 && lines.slice(at + 1).some((l) => /[$#%>❯]/.test(l.textContent));
        },
        { sel: rootSelector, needle: text },
      );
      if (!prompted) return false;
      return (found = await runRect(page, rootSelector, text)) !== null;
    },
    10000,
    `a line with ${text}, with the prompt back below it`,
  );
  return found;
}

/**
 * Press on `from`'s first cell, sweep to `to`'s last cell (the same run when
 * `to` is omitted) and release, pausing on the end for two frames: the
 * browser hands moves over once a frame, so the last one has landed by then.
 */
async function dragSelect(page, from, to = from) {
  await page.mouse.move(from.first, from.y);
  await page.mouse.down();
  await page.mouse.move(to.last, to.y, { steps: 10 });
  await afterFrames(page, 2);
  await page.mouse.move(to.last + 0.5, to.y);
  await page.mouse.up();
}

/**
 * Every rectangle the selection paints, as the user sees it: the range's own
 * boxes with an area, and the fill a row it runs past gets to the pane's edge.
 */
async function paintedSelection(page) {
  return await page.evaluate(() => {
    const boxes = [];
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      boxes.push(...selection.getRangeAt(0).getClientRects());
    }
    for (const row of document.querySelectorAll('.terminal-line-selected-on')) {
      boxes.push(row.getBoundingClientRect());
    }
    return boxes
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }));
  });
}

const outside = (r, box) =>
  r.left < box.left - 1 ||
  r.right > box.right + 1 ||
  r.top < box.top - 1 ||
  r.bottom > box.bottom + 1;

/** Press on `from`'s first cell, sweep to `(x, y)` in steps, pause and release there. */
async function dragTo(page, from, x, y) {
  await page.mouse.move(from.first, from.y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 15 });
  await afterFrames(page, 2);
  await page.mouse.move(x + 0.5, y);
  await page.mouse.up();
  // The fill past a row's end follows the selection a frame later.
  await afterFrames(page, 2);
}

/** What the browser says is selected right now, '' when nothing is. */
async function selectedText(page) {
  return await page.evaluate(() => window.getSelection()?.toString() ?? '');
}

/**
 * The selection as the user SEES it: the rectangle its range paints over, or
 * null when the selection is gone or collapsed. A selection that exists but
 * covers no pixels is not a selection anyone can point at.
 */
async function selectionRect(page) {
  return await page.evaluate(() => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const r = selection.getRangeAt(0).getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    };
  });
}

/**
 * Records what each copy puts on the clipboard, read off the copy event after
 * the app's own handler has set it: the system clipboard needs a permission no
 * headless browser grants. `copiedText` is null until a copy happens.
 */
async function recordCopies(page) {
  await page.evaluate(() => {
    window.__copied = null;
    window.addEventListener('copy', (e) => {
      window.__copied = e.clipboardData.getData('text/plain');
    });
  });
}

async function copiedText(page) {
  return await page.evaluate(() => window.__copied);
}

/**
 * The snackbar notice whose text contains `text`, once it is on screen: in
 * the viewport, with an area, and on top where it is drawn. A notice in the
 * DOM that nobody can see says nothing.
 */
async function shownNotice(page, text, timeout = 5000) {
  let notice = null;
  await waitForCondition(
    page,
    async () => {
      notice = await page.evaluate((needle) => {
        const el = [...document.querySelectorAll('[data-testid="snackbar-item"]')].find((n) =>
          n.textContent.includes(needle),
        );
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          text: el.textContent,
          role: el.getAttribute('role'),
          width: r.width,
          height: r.height,
          shown:
            r.width > 0 &&
            r.height > 0 &&
            r.left >= 0 &&
            r.top >= 0 &&
            r.right <= window.innerWidth &&
            r.bottom <= window.innerHeight &&
            el.contains(hit),
        };
      }, text);
      return notice?.shown === true;
    },
    timeout,
    async () =>
      `the notice "${text}" on screen (saw ${JSON.stringify(notice)}; snackbar: ${JSON.stringify(
        await page.evaluate(() =>
          [...document.querySelectorAll('[data-testid="snackbar-item"]')].map((n) => n.textContent),
        ),
      )})`,
  );
  return notice;
}

/**
 * The colour on screen at each `{x, y}` (CSS pixels), from one screenshot of
 * the page: what the user sees there after every layer, selection paint
 * included, has been composited. The PNG is decoded by the page itself.
 */
async function screenPixels(page, points) {
  const png = await page.screenshot();
  return await page.evaluate(
    async ({ b64, points }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const c = canvas.getContext('2d');
      c.drawImage(img, 0, 0);
      const scale = img.naturalWidth / window.innerWidth;
      return points.map(({ x, y }) => {
        const [r, g, b] = c.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
        return { r, g, b };
      });
    },
    { b64: png.toString('base64'), points },
  );
}

/**
 * The colour pair selected text wears, worked out from the theme rather than
 * read off the variables that paint it: the theme's background as text, on a
 * grey of three quarters its foreground over its background, 99% opaque.
 */
async function selectionPair(page) {
  return await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.backgroundColor =
      'color-mix(in srgb, color-mix(in srgb, var(--term-foreground) 75%, var(--term-background)) 99%, transparent)';
    probe.style.color = 'var(--term-background)';
    document.body.appendChild(probe);
    const style = getComputedStyle(probe);
    const pair = { bg: style.backgroundColor, fg: style.color };
    probe.remove();
    return pair;
  });
}

module.exports = {
  selectionPair,
  runRect,
  shownRunRect,
  dragSelect,
  dragTo,
  selectedText,
  paintedSelection,
  outside,
  selectionRect,
  recordCopies,
  copiedText,
  shownNotice,
  screenPixels,
};
