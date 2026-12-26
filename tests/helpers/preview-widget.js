/**
 * The preview widget (`tmuxy open`) as the user sees it: shared by the
 * preview suites.
 */

const { TMUXY_CLI } = require('./config');
const {
  typeInTerminal,
  pressEnter,
  getPrefixKey,
  waitForPrefixActive,
  waitForPrefixConsumed,
} = require('./keyboard');

/**
 * The active pane's preview, as the user sees it: the document or the page's
 * frame. `frames` counts the page frames in the pane: a page whose file
 * changed loads in a second frame under the one on screen, and is the page
 * the user sees, and the one that reads the keys, only once it is alone.
 */
function activePreview(page) {
  return page.evaluate(() => {
    const { activePaneId } = window.app.view();
    const pane = document.querySelector(`.pane-wrapper[data-pane-id="${activePaneId}"]`);
    const md = pane?.querySelector('.preview-markdown');
    const h1 = md?.querySelector('h1');
    const svg = md?.querySelector('.preview-diagram svg');
    const img = md?.querySelector('img');
    const frontMatter = md?.querySelector('.preview-front-matter');
    const frame = pane?.querySelector('iframe.preview-frame');
    const box = (el) => {
      const r = el?.getBoundingClientRect();
      return r ? { width: r.width, height: r.height } : null;
    };
    return {
      paneId: activePaneId,
      heading: h1?.textContent ?? null,
      headingBox: box(h1),
      diagram: box(svg),
      imageWidth: img?.naturalWidth ?? 0,
      frontMatter: frontMatter?.innerText ?? null,
      frontMatterBox: box(frontMatter),
      strays: md ? md.querySelectorAll('hr, h2').length : 0,
      scrollTop: md?.scrollTop ?? 0,
      frame: frame
        ? { box: box(frame), title: frame.title, scrollY: Number(frame.dataset.scrollY ?? 0) }
        : null,
      frames: pane?.querySelectorAll('iframe.preview-frame').length ?? 0,
      widget: !!pane?.querySelector('.preview'),
    };
  });
}

/** The page's frame, as Playwright reaches into it; null while there is none. */
function previewFrame(page) {
  return page.frames().find((f) => f.url().includes('/api/preview/')) ?? null;
}

/** `tmuxy open <file>`, typed at the active pane's shell. */
async function openPreview(ctx, file) {
  await typeInTerminal(ctx.page, `clear; ${TMUXY_CLI} open ${file}`);
  await pressEnter(ctx.page);
}

/**
 * The terminal type of the pane holding `selector`: the size the pane's
 * terminal is drawn at (the panes' own when the user set one, else the app's;
 * the phone fits it to its grid) in the app's mono family. Runs in the page.
 */
function paneType(selector) {
  const probe = document.createElement('span');
  probe.style.fontSize = 'var(--tmuxy-terminal-font-size, var(--tmuxy-font-size))';
  probe.style.fontFamily = 'var(--font-mono)';
  document.querySelector(selector).parentElement.append(probe);
  const style = getComputedStyle(probe);
  const type = { size: style.fontSize, family: style.fontFamily };
  probe.remove();
  return type;
}

/** The prefix, then `key`, as the user presses them. */
async function pressPrefixed(page, key) {
  const prefix = await getPrefixKey(page);
  await page.keyboard.press(prefix.modifier ? `${prefix.modifier}+${prefix.key}` : prefix.key);
  await waitForPrefixActive(page);
  await page.keyboard.press(key);
  await waitForPrefixConsumed(page);
}

/** A pane's row in the sidebar tree, as the user sees it; null while there is none. */
function treeRow(page, paneId) {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="tree-pane-${id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const text = (sel) => el.querySelector(sel)?.textContent ?? null;
    return {
      visible: r.width > 0 && r.height > 0 && r.left >= 0,
      icon: text('.sidebar-tree-icon'),
      name: text('.sidebar-tree-name'),
      title: text('.sidebar-tree-title'),
    };
  }, paneId);
}

/**
 * Watch every frame the page draws, from now on, for text holding any of
 * `needles`: each animation frame reads the page's visible text
 * (`innerText`, which skips what is not drawn). Returns `stop`, which
 * resolves to the frames watched and, by needle, the drawn text around it in
 * each frame that held it.
 */
async function watchDrawnText(page, needles) {
  await page.evaluate((wanted) => {
    const seen = Object.fromEntries(wanted.map((needle) => [needle, []]));
    let frames = 0;
    let on = true;
    const sample = () => {
      if (!on) return;
      frames += 1;
      const drawn = document.body.innerText;
      for (const needle of wanted) {
        const at = drawn.indexOf(needle);
        if (at >= 0) seen[needle].push(drawn.slice(Math.max(0, at - 40), at + 80));
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    window.__tmuxyDrawnText = () => {
      on = false;
      return { frames, seen };
    };
  }, needles);
  return () => page.evaluate(() => window.__tmuxyDrawnText());
}

module.exports = {
  activePreview,
  openPreview,
  paneType,
  pressPrefixed,
  previewFrame,
  treeRow,
  watchDrawnText,
};
