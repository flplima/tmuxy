const { describeE2E, focusTerminal, waitForTerminalText, pressEnter } = require('./helpers');
const { waitUntil } = require('./helpers/wait');
const { isDeepStrictEqual } = require('node:util');

// The OS positions its candidate window from the focused field's screen coordinates.
function waitForImeAnchor(page) {
  return page.waitForFunction(() => {
    const field = document.activeElement.getBoundingClientRect();
    const cursor = document.querySelector('.pane-active .terminal-cursor').getBoundingClientRect();
    return (
      cursor.width > 0 &&
      cursor.height > 0 &&
      Math.abs(field.left - cursor.left) < 1 &&
      Math.abs(field.top - cursor.top) < 1 &&
      Math.abs(field.height - cursor.height) < 1
    );
  });
}

describeE2E('Terminal composition', {}, (ctx) => {
  test('composing between words keeps the suffix visible and the native input at the scaled cursor', async () => {
    await ctx.setupPage();
    const { page } = ctx;
    await page.addStyleTag({
      content: '.app-container { transform: scale(.75); transform-origin: top left; }',
    });
    await focusTerminal(page);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.insertText', { text: 'HEADTAIL' });
      await waitForTerminalText(page, 'HEADTAIL');
      const cursor = page.locator('.pane-active .terminal-cursor');
      const end = Number(await cursor.getAttribute('data-cursor-x'));
      for (let i = 0; i < 'TAIL'.length; i++) await page.keyboard.press('ArrowLeft');
      await page.waitForFunction(
        (col) =>
          Number(document.querySelector('.pane-active .terminal-cursor').dataset.cursorX) === col,
        end - 4,
      );
      await waitForImeAnchor(page);
      for (const text of ['ni', 'nihaonihao']) {
        await cdp.send('Input.imeSetComposition', {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
        const run = page.locator('.pane-active .terminal-line').getByText(text, { exact: true });
        await run.waitFor({ state: 'visible' });
        const suffix = page
          .locator('.pane-active .terminal-line')
          .getByText('TAIL', { exact: true });
        const a = await run.boundingBox();
        const b = await suffix.boundingBox();
        const c = await cursor.boundingBox();
        expect(a.width).toBeGreaterThan(0);
        expect(b.width).toBeGreaterThan(0);
        expect(Math.abs(b.x - a.x - a.width)).toBeLessThan(1);
        expect(Math.abs(c.x - b.x)).toBeLessThan(1);
        expect(Math.abs(c.y - b.y)).toBeLessThan(1);
        await waitForImeAnchor(page);
      }
      await cdp.send('Input.insertText', { text: '你好' });
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.pane-active .terminal-line')].some(
          (row) =>
            row.textContent.includes('HEAD你好TAIL') && row.getBoundingClientRect().height > 0,
        ),
      );
      await waitForImeAnchor(page);
    } finally {
      await cdp.detach();
    }
  });

  test('a bordered prompt grows during composition and returns to its original position on cancel', async () => {
    await ctx.setupPage();
    const { page } = ctx;
    await focusTerminal(page);
    const cdp = await page.context().newCDPSession(page);
    const cursor = page.locator('.pane-active .terminal-cursor');
    const header = page.getByText('TOP BORDER', { exact: true });
    const footer = page.getByText('STATUS BELOW', { exact: true });
    try {
      await cdp.send('Input.insertText', {
        text: "printf 'TOP BORDER\\r\\nINPUT\\r\\nSTATUS BELOW\\r\\033[1A\\033[12G'; IFS= read -r answer",
      });
      await pressEnter(page);
      await footer.waitFor({ state: 'visible' });
      await waitForImeAnchor(page);
      const start = await cursor.boundingBox();
      const top = await header.boundingBox();
      const bottom = await footer.boundingBox();
      const columns = await cursor.evaluate(
        (el) => el.parentElement.clientWidth / el.getBoundingClientRect().width,
      );
      const text = 'nihao'.repeat(Math.ceil(columns / 5));
      await cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
      await page.waitForFunction(
        ({ start, top, gap }) => {
          const rows = Array.from(document.querySelectorAll('.pane-active .terminal-line'));
          const a = rows.find((r) => r.textContent === 'TOP BORDER')?.getBoundingClientRect();
          const b = rows.find((r) => r.textContent === 'STATUS BELOW')?.getBoundingClientRect();
          const cur = document
            .querySelector('.pane-active .terminal-cursor')
            .getBoundingClientRect();
          return (
            a &&
            b &&
            a.top >= 0 &&
            b.top - a.top >= gap + start.height - 1 &&
            cur.top >= a.bottom &&
            cur.bottom <= b.top + 1 &&
            a.top <= top.y
          );
        },
        { start, top, gap: bottom.y - top.y },
      );
      await waitForImeAnchor(page);
      const last = await cursor.boundingBox();
      await cdp.send('Input.imeSetComposition', { text, selectionStart: 2, selectionEnd: 2 });
      await page.waitForFunction(
        (y) =>
          document.querySelector('.pane-active .terminal-cursor').getBoundingClientRect().top < y,
        last.y,
      );
      await waitForImeAnchor(page);
      await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
      await waitForImeAnchor(page);
      await waitUntil(
        async () => {
          const boxes = await Promise.all([
            cursor.boundingBox(),
            header.boundingBox(),
            footer.boundingBox(),
          ]);
          return isDeepStrictEqual(boxes, [start, top, bottom]);
        },
        { what: 'the original cursor and prompt bounds after cancel' },
      );
    } finally {
      await cdp.detach();
    }
  });

  // Keys reach the pane through the window's keydown wherever the focus is;
  // text that arrives as input events (an IME commit, dictation, the emoji
  // picker) reaches it only through the focused hidden input.
  test('text sent as input events reaches the pane after the palette, the app menu or the tab overview closes', async () => {
    await ctx.setupPage();
    const { page } = ctx;
    await focusTerminal(page);
    const paletteKeys = process.platform === 'darwin' ? 'Meta+k' : 'Control+Shift+K';
    const overlays = [
      {
        name: 'palette',
        open: () => page.keyboard.press(paletteKeys),
        shown: '.command-palette-input',
      },
      {
        name: 'menu',
        open: () => page.click('.app-menu-button'),
        shown: '[role="menu"][aria-label="Application"]',
      },
      {
        name: 'overview',
        open: () => page.click('[data-testid="tab-overview-toggle"]'),
        shown: '[data-testid="tab-overview"]',
      },
    ];
    const cdp = await page.context().newCDPSession(page);
    try {
      for (const overlay of overlays) {
        await overlay.open();
        await page.locator(overlay.shown).waitFor({ state: 'visible' });
        await page.keyboard.press('Escape');
        await page.locator(overlay.shown).waitFor({ state: 'detached' });
        const token = `after_${overlay.name}_${Date.now()}`;
        await cdp.send('Input.insertText', { text: `echo ${token}` });
        await pressEnter(page);
        await waitForTerminalText(page, token);
      }
    } finally {
      await cdp.detach();
    }
  });
});
