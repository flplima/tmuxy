/**
 * Input & Interaction E2E Tests (Copy Round-Trip Suite)
 *
 * Prints one rich corpus — CJK wide characters, wide emoji with ASCII
 * neighbours, NFD combining marks, a full-width rule followed by a second line,
 * and a soft-wrapped URL longer than the pane — and copies it through all four
 * user copy paths, asserting byte-for-byte UTF-8 equality with what was printed:
 *   1. Mouse drag selection on the live screen (copy-on-select)
 *   2. Ctrl+Shift+C over the live selection
 *   3. Copy-mode yank (line selection `V` over the whole corpus and char
 *      selection `v` with `0`/`$` across CJK, emoji, and combining marks)
 *   4. Select all (`Ctrl+Shift+a` + `Ctrl+Shift+c`) once the corpus has
 *      scrolled off-screen into tmux history
 */

const {
  describeE2E,
  focusPage,
  runCommand,
  getCopyModeState,
  waitForCopyMode,
  waitForTmuxOutOfMode,
  enterCopyModeAndWait,
} = require('./helpers');
const {
  runRect,
  shownRunRect,
  dragSelect,
  selectedText,
  recordCopies,
  copiedText,
} = require('./helpers/selection-drag');
const { waitUntil } = require('./helpers/wait');

/**
 * Built with printf and octal UTF-8 escapes so the typed command line holds
 * none of the markers or literal UTF-8 text it prints.
 */
const PRINT_CORPUS = [
  'c=$(tput cols)',
  'printf \'CORPUS_%s_START %d\\n\' RT "$c"',
  "printf 'CJK: \\346\\227\\245\\346\\234\\254\\350\\252\\236\\343\\203\\206\\343\\202\\271\\343\\203\\210abc\\n'",
  "printf 'EMOJI: \\342\\234\\205 \\360\\237\\232\\200\\360\\237\\216\\211abc\\n'",
  "printf 'COMBINING: cafe\\314\\201 a\\314\\200\\n'",
  "printf '%*s\\n' \"$c\" '' | tr ' ' =",
  "printf 'AFTER_%s_RULE\\n' FULL",
  'printf "https://example.com/path/%0${c}d/report?a=1&b=%s\\n" 0 2',
  "printf 'CORPUS_%s_END\\n' RT",
].join('; ');

const CJK_LINE = 'CJK: 日本語テストabc';
const EMOJI_LINE = 'EMOJI: ✅ 🚀🎉abc';
const COMBINING_LINE = 'COMBINING: cafe\u0301 a\u0300';

function expectedCorpus(cols) {
  return [
    `CORPUS_RT_START ${cols}`,
    CJK_LINE,
    EMOJI_LINE,
    COMBINING_LINE,
    '='.repeat(cols),
    'AFTER_FULL_RULE',
    `https://example.com/path/${'0'.repeat(cols)}/report?a=1&b=2`,
    'CORPUS_RT_END',
  ].join('\n');
}

function expectBytesEqual(actual, expected) {
  expect(actual).toBe(expected);
  expect(Buffer.from(actual, 'utf8')).toEqual(Buffer.from(expected, 'utf8'));
}

/** What `act` puts on the clipboard, read off the copy event it fires. */
async function copyOf(page, act, what) {
  await page.evaluate(() => {
    window.__copied = null;
  });
  await act();
  return waitUntil(() => copiedText(page), { what });
}

/** Move copy mode's cursor to `targetRow` using real `k`/`j` presses. */
async function moveCopyCursorToRow(page, targetRow) {
  const cs = await waitUntil(() => getCopyModeState(page), { what: 'copy-mode state' });
  const delta = targetRow - cs.cursorRow;
  const key = delta < 0 ? 'k' : 'j';
  for (let i = 0; i < Math.abs(delta); i++) {
    await page.keyboard.press(key);
  }
  return waitUntil(
    async () => {
      const s = await getCopyModeState(page);
      return s && s.cursorRow === targetRow ? s : null;
    },
    {
      what: `copy-mode cursor to reach row ${targetRow}`,
      saw: () => getCopyModeState(page),
    },
  );
}

/** Absolute `data-row` of the last copy-mode line containing `needle`. */
async function copyModeRowOf(page, needle) {
  return waitUntil(
    () =>
      page.evaluate((text) => {
        const rows = [...document.querySelectorAll('[data-copy-mode="true"] .terminal-line')];
        const hits = rows.filter(
          (el) => el.getBoundingClientRect().height > 0 && (el.textContent || '').includes(text),
        );
        const match = hits[hits.length - 1];
        if (!match) return null;
        const n = Number(match.dataset.row);
        return Number.isFinite(n) ? n : null;
      }, needle),
    { what: `copy-mode row containing "${needle}"` },
  );
}

describeE2E('Copy round-trip across all four copy paths', {}, (ctx) => {
  test('CJK, emoji, combining marks, full-width rule, and wrapped URL round-trip byte-for-byte via drag, Ctrl+Shift+C, copy-mode yank, and select-all scrollback', async () => {
    await ctx.setupPage();
    await focusPage(ctx.page);
    await runCommand(ctx.page, PRINT_CORPUS, 'CORPUS_RT_END');
    await recordCopies(ctx.page);

    // Wait for the prompt below CORPUS_RT_END so every corpus row is settled
    // on screen before measuring coordinates.
    const endRect = await shownRunRect(ctx.page, '.pane-layout-item', 'CORPUS_RT_END');
    const cols = await waitUntil(
      () =>
        ctx.page.evaluate(() => {
          const lines = [...document.querySelectorAll('.pane-layout-item .terminal-line')].filter(
            (el) => el.getBoundingClientRect().height > 0,
          );
          for (let i = lines.length - 1; i >= 0; i--) {
            const m = /CORPUS_RT_START (\d+)/.exec(lines[i].textContent || '');
            if (m) return Number(m[1]);
          }
          return null;
        }),
      { what: 'CORPUS_RT_START line with pane column count' },
    );
    const startMarker = `CORPUS_RT_START ${cols}`;
    const startRect = await runRect(ctx.page, '.pane-layout-item', startMarker);
    expect(startRect).not.toBeNull();
    expect(endRect.box.top).toBeGreaterThan(startRect.box.top);

    const expected = expectedCorpus(cols);

    // 1. Mouse drag selection on the live screen (copy-on-select).
    const dragCopy = await copyOf(
      ctx.page,
      () => dragSelect(ctx.page, startRect, endRect),
      'live-screen drag selection to copy the corpus',
    );
    expectBytesEqual(dragCopy, expected);

    // 2. Ctrl+Shift+C over the active live selection from the drag above.
    const liveSelected = await waitUntil(() => selectedText(ctx.page), {
      what: 'live drag selection to remain active before Ctrl+Shift+C',
    });
    expect(liveSelected).toContain('CORPUS_RT_START');
    const ctrlShiftCCopy = await copyOf(
      ctx.page,
      () => ctx.page.keyboard.press('Control+Shift+C'),
      'Ctrl+Shift+C to copy the live selection',
    );
    expectBytesEqual(ctrlShiftCCopy, expected);
    await waitUntil(async () => (await selectedText(ctx.page)) === '', {
      what: 'Ctrl+Shift+C to clear the live selection after copying',
    });

    // 3a. Copy-mode line yank (`prefix [`, navigate to end, `V`, up to start, `y`).
    await enterCopyModeAndWait(ctx.page);
    const cmStartRow = await copyModeRowOf(ctx.page, startMarker);
    const cmEndRow = await copyModeRowOf(ctx.page, 'CORPUS_RT_END');
    await moveCopyCursorToRow(ctx.page, cmEndRow);
    await ctx.page.keyboard.press('V');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.selectionMode === 'line', {
      what: 'V to open line selection in copy mode',
    });
    await moveCopyCursorToRow(ctx.page, cmStartRow);
    const copyModeLineYank = await copyOf(
      ctx.page,
      () => ctx.page.keyboard.press('y'),
      'copy-mode line yank (V..y) to copy the corpus',
    );
    expectBytesEqual(copyModeLineYank, expected);
    await waitForCopyMode(ctx.page, false);

    // 3b. Copy-mode char yank (`0`, `l` past wide emoji / combining marks, `v`, `$`, `y`).
    // Exercises cell-indexed char slicing and `$` landing on exact display columns
    // rather than UTF-16 offsets (2-cell emoji and 2-unit combining graphemes).
    await waitForTmuxOutOfMode(ctx.page);
    await enterCopyModeAndWait(ctx.page);
    const emojiRow = await copyModeRowOf(ctx.page, 'EMOJI:');
    const combiningRow = await copyModeRowOf(ctx.page, 'COMBINING:');
    // "EMOJI: " (7) + "✅" (2) + " " (1) + "🚀" (2) + "🎉" (2) = col 14 is 'a', col 16 is 'c'.
    await moveCopyCursorToRow(ctx.page, emojiRow);
    await ctx.page.keyboard.press('0');
    for (let i = 0; i < 14; i++) await ctx.page.keyboard.press('l');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.cursorCol === 14, {
      what: 'cursor to reach col 14 (a) after wide emoji',
    });
    await ctx.page.keyboard.press('v');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.selectionMode === 'char', {
      what: 'v to open char selection after wide emoji',
    });
    await ctx.page.keyboard.press('$');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.cursorCol === 16, {
      what: '$ to land on col 16 (c) on the wide-emoji row',
      saw: () => getCopyModeState(ctx.page),
    });
    const emojiTailYank = await copyOf(
      ctx.page,
      () => ctx.page.keyboard.press('y'),
      'copy-mode char yank of ASCII tail after wide emoji',
    );
    expectBytesEqual(emojiTailYank, 'abc');
    await waitForCopyMode(ctx.page, false);

    // "COMBINING: " (11) + "cafe\u0301" (4 cells) + " " (1) + "a\u0300" (1 cell) => col 11..16.
    await waitForTmuxOutOfMode(ctx.page);
    await enterCopyModeAndWait(ctx.page);
    await moveCopyCursorToRow(ctx.page, combiningRow);
    await ctx.page.keyboard.press('0');
    for (let i = 0; i < 11; i++) await ctx.page.keyboard.press('l');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.cursorCol === 11, {
      what: 'cursor to reach col 11 (c) on combining-mark row',
    });
    await ctx.page.keyboard.press('v');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.selectionMode === 'char', {
      what: 'v to open char selection on combining-mark row',
    });
    await ctx.page.keyboard.press('$');
    await waitUntil(async () => (await getCopyModeState(ctx.page))?.cursorCol === 16, {
      what: '$ to land on col 16 (a\\u0300) on combining-mark row',
      saw: () => getCopyModeState(ctx.page),
    });
    const combiningYank = await copyOf(
      ctx.page,
      () => ctx.page.keyboard.press('y'),
      'copy-mode char yank of NFD combining marks',
    );
    expectBytesEqual(combiningYank, 'cafe\u0301 a\u0300');
    await waitForCopyMode(ctx.page, false);

    // 4. Push the corpus into off-screen scrollback, then select-all (`Ctrl+Shift+a` + `Ctrl+Shift+c`).
    await waitForTmuxOutOfMode(ctx.page);
    await runCommand(ctx.page, 'seq 1 80', '80');
    await shownRunRect(ctx.page, '.pane-layout-item', '80');

    await ctx.page.keyboard.press('Control+Shift+a');
    await waitUntil(
      async () => {
        const cs = await getCopyModeState(ctx.page);
        return (
          cs?.mode === 'scroll' &&
          cs.selectionMode === 'line' &&
          !cs.loading &&
          cs.loadedRanges?.[0]?.[0] === 0 &&
          cs.totalLines > cs.height &&
          cs.cursorRow === cs.totalLines - 1
        );
      },
      {
        what: 'select-all to cover the loaded off-screen scrollback',
        saw: () => getCopyModeState(ctx.page),
        deadline: 20000,
      },
    );

    const selectAllCopy = await copyOf(
      ctx.page,
      () => ctx.page.keyboard.press('Control+Shift+c'),
      'Ctrl+Shift+C to copy all loaded scrollback',
    );
    await waitForCopyMode(ctx.page, false);

    const beginIdx = selectAllCopy.lastIndexOf(startMarker);
    const endIdx = selectAllCopy.indexOf('CORPUS_RT_END', beginIdx);
    expect(beginIdx).toBeGreaterThanOrEqual(0);
    expect(endIdx).toBeGreaterThan(beginIdx);
    const scrollbackSlice = selectAllCopy.slice(beginIdx, endIdx + 'CORPUS_RT_END'.length);
    expectBytesEqual(scrollbackSlice, expected);
  }, 180000);
});
