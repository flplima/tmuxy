/**
 * Pane Operations
 *
 * Pane information, split, navigate, swap, zoom, kill, layout, and resize.
 */

const { waitForCondition, waitForSettled } = require('./browser');
const { tmuxSideOfSession } = require('./tmux-side');
const { waitBudget } = require('./config');
const { inPage } = require('./story-module');
const {
  sendKeyCombo,
  sendPrefixCommand,
  tmuxCommandKeyboard,
  typeInTerminal,
  pressEnter,
} = require('./keyboard');

// ==================== Pane Information ====================

/**
 * The state a pane's header shows (`needs-input`, `working`, …), or null
 * when no mark is drawn. A group's member wears its mark in its tab; a lone
 * pane's header draws it as the button that opens the pane menu. A pane
 * alone in its tab has no header, so give it a neighbour first.
 */
async function paneHeaderMark(page, paneId) {
  return page.evaluate((id) => {
    const mark = document.querySelector(
      `[data-pane-tab="${id}"] .pane-state-mark, [data-pane-id="${id}"] .pane-header-icon-menu .pane-state-mark`,
    );
    const box = mark?.getBoundingClientRect();
    if (!mark || !box || box.width === 0) return null;
    return [...mark.classList].find((c) => c.startsWith('is-'))?.slice(3) ?? null;
  }, paneId);
}

/**
 * The name a pane's header shows, as drawn, or null when it draws none: a
 * group's member in its tab, a lone pane in its own header.
 */
async function paneHeaderTitle(page, paneId) {
  return page.evaluate((id) => {
    const title = document.querySelector(
      `[data-pane-tab="${id}"] .pane-tab-title, [data-pane-id="${id}"] .pane-tab-title`,
    );
    const box = title?.getBoundingClientRect();
    if (!title || !box || box.width === 0) return null;
    return title.textContent.trim();
  }, paneId);
}

/**
 * An element that draws a pane: its layout wrapper, its terminal, a float, the
 * dock. A pane carries its id on more than one of them, so callers count
 * distinct ids. The tree's rows carry it too, for every tab's panes.
 */
const DRAWN_PANE = '[data-pane-id]:not(.sidebar-tree-pane)';

/** A pane of the grid: one element per pane, its wrapper. */
const GRID_PANE = '.pane-container .pane-layout-item[data-pane-id]';

/**
 * Whether the user can see `el` (runs in the page, rebuilt there from its
 * text, so it stays self-contained). A background tab and a parked group
 * member keep their panes mounted, hidden; a box of no size or outside the
 * viewport is in the DOM and not on screen.
 */
const onScreen = (el) => {
  if (el.closest('.pane-window-hidden') || getComputedStyle(el).visibility === 'hidden') {
    return false;
  }
  const box = el.getBoundingClientRect();
  return (
    box.width >= 1 &&
    box.height >= 1 &&
    box.right > 0 &&
    box.bottom > 0 &&
    box.left < window.innerWidth &&
    box.top < window.innerHeight
  );
};

/** The distinct panes `selector` finds on screen, each with its first element's box (runs in the page). */
const shownPaneBoxes = (selector, isShown) => {
  const seen = new Map();
  for (const el of document.querySelectorAll(selector)) {
    if (!seen.has(el.dataset.paneId) && isShown(el)) {
      seen.set(el.dataset.paneId, el.getBoundingClientRect().toJSON());
    }
  }
  return [...seen].map(([id, box]) => ({ id, box }));
};

/**
 * The panes the user can see, as `{ id, box }` in document order: every
 * element that draws one (`DRAWN_PANE`), or only the grid's (`GRID_PANE`).
 */
function shownPanes(page, selector = DRAWN_PANE) {
  return page.evaluate(inPage(shownPaneBoxes, [selector], [onScreen]));
}

/** How many distinct panes the page shows. */
async function getUIPaneCount(page) {
  return (await shownPanes(page)).length;
}

/**
 * Wait until the page shows `expectedCount` distinct panes; throw past the
 * budget with what the page and the client hold. A page still loading (a
 * reload a test just made) has no answer yet, which is not a wrong one.
 */
async function waitForPaneCount(page, expectedCount, timeout = 10000) {
  let seen = null;
  await waitForCondition(
    page,
    async () => {
      seen = await shownPanes(page).catch((err) => err);
      return Array.isArray(seen) && seen.length === expectedCount;
    },
    timeout,
    async () => {
      const client = await page
        .evaluate(() => window.app?.view().visiblePaneIds)
        .catch((err) => err.message);
      const dom = Array.isArray(seen)
        ? JSON.stringify(seen.map((p) => p.id))
        : `unreadable: ${seen?.message}`;
      return `${expectedCount} panes on screen\n  DOM panes: ${dom}\n  client's visible panes: ${JSON.stringify(client)}`;
    },
  );
}

/**
 * The terminals the user can actually SEE, newest layout first.
 *
 * Not every `[role="log"]` in the DOM is on screen — a pane in a background
 * tab, a parked pane-group member and a closed sidebar all keep their content
 * mounted. Joining all of them let a test pass on text nobody could read,
 * which docs/TESTS.md forbids. Each entry carries the index of its log among
 * all logs, so a follow-up check can address that exact element.
 *
 * `scope` is a CSS selector for the pane to look in ('.pane-active', or
 * `[data-pane-id="%3"]`); omitted, it takes every visible terminal.
 */
async function visibleTerminals(page, scope) {
  const read = (sel, isShown) => {
    const logs = [...document.querySelectorAll('[role="log"]')];
    const wanted = sel ? new Set([...document.querySelectorAll(sel + ' [role="log"]')]) : null;
    const out = [];
    logs.forEach((log, index) => {
      if ((wanted && !wanted.has(log)) || !isShown(log)) return;
      // Row by row, with a newline between rows. The log's own textContent
      // fused consecutive rows (`TOUCH_KBD_OKTOUCH_KBD_OK`) and lost the
      // space a wrapped line carried at its wrap column, so a long command
      // read back as garbled when it was intact.
      const rows = [...log.querySelectorAll('.terminal-line')].map((row) => row.textContent || '');
      out.push({
        index,
        text: rows.length > 0 ? rows.join('\n') : log.textContent || '',
        box: log.getBoundingClientRect().toJSON(),
      });
    });
    return out;
  };
  return await page.evaluate(inPage(read, [scope ?? null], [onScreen]));
}

/**
 * The text of every terminal on screen, or of the one `scope` names.
 */
async function getTerminalText(page, { scope } = {}) {
  const seen = await visibleTerminals(page, scope);
  return seen.map((t) => t.text).join('\n');
}

/**
 * Whether `text` is not merely present in the log at `index`, but READABLE:
 * the line carrying it has a real box and that box is inside its pane. A line
 * scrolled out of its pane is in the DOM and not on screen.
 *
 * The pane's own visibility is already established by `visibleTerminals`, so
 * the line is not re-tested against the viewport: terminal content lives in a
 * container taller than the window, and a line can sit outside the viewport's
 * box while being exactly what the user is reading.
 */
async function textIsReadable(page, index, text) {
  return await page.evaluate(
    ([logIndex, searchText]) => {
      const log = document.querySelectorAll('[role="log"]')[logIndex];
      if (!log || !(log.textContent || '').includes(searchText)) return { ok: false, why: 'gone' };
      const line =
        [...log.querySelectorAll('*')]
          .reverse()
          .find((el) => (el.textContent || '').includes(searchText)) ?? log;
      const pane = log.getBoundingClientRect();
      const rect = line.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return { ok: false, why: 'the line has no box' };
      if (rect.bottom <= pane.top || rect.top >= pane.bottom)
        return { ok: false, why: 'the line is clipped outside its pane' };
      return { ok: true };
    },
    [index, text],
  );
}

/**
 * Wait for specific text to appear in terminal.
 * Uses Node-side polling with page.evaluate for reliable cross-environment behavior.
 * (Browser-side waitForFunction can miss transient DOM states on CI.)
 */
async function waitForTerminalText(page, text, timeout = 15000, { scope, notOnLineWith } = {}) {
  let why = 'it never appeared';
  // `notOnLineWith` skips rows that also carry it — the typed command line,
  // when what is awaited is that command's output.
  const counts = (row) => row.includes(text) && !(notOnLineWith && row.includes(notOnLineWith));
  await waitForCondition(
    page,
    async () => {
      for (const terminal of await visibleTerminals(page, scope)) {
        if (!terminal.text.split('\n').some(counts)) continue;
        const verdict = await textIsReadable(page, terminal.index, text);
        if (verdict.ok) return true;
        why = verdict.why;
      }
      return false;
    },
    timeout,
    async () => {
      const content = await getTerminalText(page, { scope });
      return `"${text}" to be visible in the terminal (${why}). Content (${content.length} chars): "${content.slice(0, 200)}"`;
    },
  );
  return await getTerminalText(page, { scope });
}

/**
 * Whether one terminal's text shows a shell sitting at a prompt, waiting.
 *
 * The prompt character has to be at the END of the text, not merely somewhere
 * in it. A `>` or `$` in the output of a previous command satisfied "somewhere"
 * and made this report ready while the shell was still mid-command, which is
 * how waiting for the prompt could succeed and the NEXT step fail instead.
 *
 * The cursor lives inside `[role="log"]` and always contributes a character
 * (`Cursor.tsx`), so the raw text ends with the cursor's cell. At a prompt the
 * cursor sits one cell past it over blank space, so trimming reveals the
 * prompt; mid-command it sits over the glyph it is covering, which is exactly
 * the state this must reject.
 */
function showsShellPrompt(text) {
  return /[$#%>❯]$/.test((text || '').trimEnd());
}

/**
 * The hard stop for a pane that never produces a prompt: far longer than any
 * shell takes to write its first byte on a cold loaded runner, and well under
 * jest's per-test timeout, so a blank pane fails here with what is on screen
 * rather than as a bare `Exceeded timeout`.
 */
const PROMPT_CEILING = 45000;

/**
 * Wait for a shell prompt to appear in a terminal on screen.
 *
 * Patience, not a stopwatch. `timeout` bounds how long the terminal may go
 * WITHOUT CHANGING, and any change resets it, so a slow runner that is still
 * drawing keeps its wait: a loaded CI runner's shell can take longer than any
 * fixed deadline to write its first byte.
 *
 * `ceiling` is the only bound on a pane that never stops changing, so a
 * runaway `yes` reports here rather than as an opaque jest timeout.
 */
async function waitForShellPrompt(page, timeout = 30000, { ceiling = PROMPT_CEILING } = {}) {
  return waitForPrompts(page, 'some', timeout, ceiling);
}

/**
 * The shared loop behind both prompt waiters: `some` for "a shell is up
 * somewhere", `every` for "every pane on screen has one".
 *
 * One loop rather than two because the patience accounting is the subtle part
 * — a change resetting the clock, a separate ceiling for a pane that never
 * stops changing — and two copies of it drift.
 */
async function waitForPrompts(page, quantifier, timeout, ceiling) {
  const patience = waitBudget(timeout);
  const hardStop = waitBudget(ceiling);
  const started = Date.now();
  let lastText = null;
  let lastChange = Date.now();
  for (;;) {
    const terminals = await visibleTerminals(page);
    const ready =
      quantifier === 'every'
        ? terminals.length > 0 && terminals.every((t) => showsShellPrompt(t.text))
        : terminals.some((t) => showsShellPrompt(t.text));
    if (ready) return terminals.map((t) => t.text).join('\n');

    const seen = terminals.map((t) => t.text).join('\n');
    if (seen !== lastText) {
      lastText = seen;
      lastChange = Date.now();
    }
    const quietFor = Date.now() - lastChange;
    const elapsed = Date.now() - started;
    // A pane that has shown NOTHING yet is in a different state from one that
    // showed something and stopped: it has not started, so the idle budget is
    // the wrong clock for it. Judging a cold start by `patience` turns "this
    // runner is slow to fork the first shell" into a failure — the exact thing
    // a budget measured on someone's laptop cannot know. An empty pane waits
    // for the ceiling, which is the bound that exists for "this is never going
    // to happen".
    const neverStarted = (lastText ?? '').trim() === '';
    const outOfPatience = neverStarted ? elapsed >= hardStop : quietFor >= patience;
    if (outOfPatience || elapsed >= hardStop) {
      const why = neverStarted
        ? `nothing on screen after ${elapsed}ms`
        : elapsed >= hardStop
          ? `still changing after ${elapsed}ms`
          : `unchanged for ${quietFor}ms`;
      const which =
        quantifier === 'every'
          ? `${terminals.filter((t) => !showsShellPrompt(t.text)).length} of ${terminals.length} panes have no shell prompt`
          : 'no terminal shows a shell prompt';
      throw new Error(
        `Timeout waiting for a shell prompt: ${which} (${why}). ` +
          `A prompt must be the last thing in a terminal, not merely present. ` +
          `Content (${seen.length} chars): "${seen.slice(0, 200)}"\n` +
          (await tmuxSideOfSession(page)),
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/**
 * Run a command in terminal and wait for expected output.
 * Types via browser keyboard and verifies output appears in the DOM.
 * No fallbacks — tests the real user path end-to-end.
 */
async function runCommand(page, command, expectedOutput, timeout = 20000, { scope } = {}) {
  await typeInTerminal(page, command);
  await pressEnter(page);
  // The typed command line often carries the expected text itself (`echo X`
  // waiting for X), and it is on screen before the command has run. Only a
  // row without the command's opening counts as its output.
  return await waitForTerminalText(page, expectedOutput, timeout, {
    scope,
    notOnLineWith: command.slice(0, 12),
  });
}

// ==================== UI Interactions ====================

// ==================== Split Operations ====================

/**
 * Split pane via keyboard
 */
async function splitPaneKeyboard(page, direction = 'horizontal') {
  // " = horizontal split, % = vertical split: the character a US keyboard
  // types with Shift held, which is the keydown the browser reports there.
  if (direction === 'horizontal') {
    await sendPrefixCommand(page, '"', { shift: true });
  } else {
    await sendPrefixCommand(page, '%', { shift: true });
  }
  await waitForLayoutSettled(page);
  // Done once the new pane has a shell to type into: `waitForShellPrompt`
  // would answer for the pane that was split, whose prompt was there before.
  await waitForEveryShellPrompt(page);
}

/**
 * Resolve once EVERY visible terminal shows a shell prompt.
 *
 * Patience, not a stopwatch, on the same terms as `waitForShellPrompt`: the
 * budget bounds how long the screen may go without changing, and any change
 * resets it, so a slow runner that is still drawing keeps its wait.
 */
async function waitForEveryShellPrompt(page, timeout = 30000, { ceiling = PROMPT_CEILING } = {}) {
  return waitForPrompts(page, 'every', timeout, ceiling);
}

/**
 * The grid as the user sees it: every pane on screen with its box, the pane
 * drawn active and where the keyboard sends keys (runs in the page).
 */
const screenLayout = (selector) => {
  const panes = [...document.querySelectorAll(selector)]
    .filter((el) => !el.closest('.pane-window-hidden'))
    .map((el) => {
      const r = el.getBoundingClientRect();
      return [
        el.dataset.paneId,
        Math.round(r.left),
        Math.round(r.top),
        Math.round(r.width),
        Math.round(r.height),
      ];
    })
    .filter(([, , , w, h]) => w > 0 && h > 0);
  return JSON.stringify({
    panes,
    active: document.querySelector('.pane-active')?.getAttribute('data-pane-id') ?? null,
    keys: document.querySelector('input[data-keyboard-target]')?.dataset.keyboardTarget ?? null,
  });
};

/**
 * Wait until the app has caught up with what was sent (`waitForSettled`) and
 * the grid has stopped moving: the panes on screen, their boxes, the active
 * pane and the keyboard's target the same in two looks in a row, so a layout
 * transition still animating is waited out.
 */
async function waitForLayoutSettled(page, { timeout = 10000 } = {}) {
  await waitForSettled(page, timeout);
  let previous = null;
  await waitForCondition(
    page,
    async () => {
      const current = await page.evaluate(screenLayout, DRAWN_PANE).catch(() => null);
      const same = current !== null && current === previous;
      previous = current;
      return same;
    },
    timeout,
    () => `the layout to stop moving (last seen: ${previous})`,
  );
}

// ==================== Navigation Operations ====================

/**
 * Navigate to pane via keyboard using root bindings (Ctrl+arrow).
 *
 * The config binds BOTH Ctrl+arrow and Ctrl+hjkl as root bindings (no prefix
 * needed) for pane navigation, through the same `tmuxy-nav-*` aliases. This
 * presses the arrow form, so a test written against it is not asserting which
 * letter key the config happens to use.
 */
async function navigatePaneKeyboard(page, direction) {
  const keyMap = {
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
  };

  const key = keyMap[direction];
  if (key) {
    await sendKeyCombo(page, 'Control', key);
  } else if (direction === 'next') {
    await sendPrefixCommand(page, 'o');
  } else {
    throw new Error(`navigatePaneKeyboard: no key for direction '${direction}'`);
  }
  await waitForLayoutSettled(page);
}

// ==================== Swap Operations ====================

/**
 * Swap pane via keyboard
 */
async function swapPaneKeyboard(page, direction = 'down') {
  // } = swap down, { = swap up
  if (direction === 'down') {
    await sendPrefixCommand(page, '}', { shift: true });
  } else {
    await sendPrefixCommand(page, '{', { shift: true });
  }
  await waitForLayoutSettled(page);
}

// ==================== Kill Operations ====================

/**
 * Kill pane via tmux command prompt.
 * Note: prefix+x uses confirm-before which shows a prompt in the tmux status
 * line. The keyboard actor routes 'y' via send-keys to the pane, not to the
 * confirm prompt. So we use the command prompt instead.
 */
async function killPaneKeyboard(page) {
  await tmuxCommandKeyboard(page, 'kill-pane');
  await waitForLayoutSettled(page);
}

// ==================== Layout Operations ====================

/**
 * Select a specific layout by name via tmux command
 */
async function selectLayoutKeyboard(page, name) {
  await tmuxCommandKeyboard(page, `select-layout ${name}`);
}

// ==================== Resize Operations ====================

/**
 * Resize pane via tmux command
 * @param {string} direction - 'U', 'D', 'L', 'R'
 * @param {number} amount - Number of cells to resize
 */
async function resizePaneKeyboard(page, direction, amount = 5) {
  await tmuxCommandKeyboard(page, `resize-pane -${direction} ${amount}`);
}

module.exports = {
  // Pane info
  GRID_PANE,
  paneHeaderMark,
  paneHeaderTitle,
  onScreen,
  shownPanes,
  getUIPaneCount,
  waitForPaneCount,
  getTerminalText,
  waitForTerminalText,
  waitForShellPrompt,
  showsShellPrompt,
  waitForLayoutSettled,
  runCommand,
  // Split
  splitPaneKeyboard,
  // Navigate
  navigatePaneKeyboard,
  // Swap
  swapPaneKeyboard,
  // Kill
  killPaneKeyboard,
  // Layout
  selectLayoutKeyboard,
  // Resize
  resizePaneKeyboard,
};
