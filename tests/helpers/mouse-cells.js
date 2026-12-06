/**
 * Clicks on a pane's cells, checked against what tmux delivers: the grid as
 * the user sees it, and a click a given way across one of its cells.
 */

const { waitForCondition } = require('./browser');
const { readMouseEvents } = require('./mouse-capture');

/**
 * The cell grid of a pane as the user sees it: the box the cells start in
 * and the size of one cell, read from the rendered lines rather than from the
 * app's idea of the grid — the dock draws its cells smaller than the panes.
 */
async function gridOf(page, rootSelector) {
  const grid = await page.evaluate((sel) => {
    const root = [...document.querySelectorAll(sel)].find(
      (el) => el.getBoundingClientRect().width > 0 && el.querySelector('.terminal-line'),
    );
    if (!root) return null;
    const box = root.querySelector('.pane-scroll-container').getBoundingClientRect();
    const line = root.querySelector('.terminal-line');
    return {
      x: box.x,
      y: box.y,
      cellW: parseFloat(getComputedStyle(line).getPropertyValue('--cell-w')),
      cellH: line.getBoundingClientRect().height,
    };
  }, rootSelector);
  expect(grid).not.toBeNull();
  return grid;
}

/**
 * Click `frac` of the way across cell (col, row), both 0-based, and return the
 * press tmux delivered for it.
 */
async function clickCell(page, grid, col, row, frac = 0.5) {
  const before = (await readMouseEvents(0, 200)).filter((e) => e.type === 'press').length;
  await page.mouse.click(grid.x + (col + frac) * grid.cellW, grid.y + (row + 0.5) * grid.cellH);
  const presses = await waitForCondition(
    page,
    async () => {
      const seen = (await readMouseEvents(0, 200)).filter((e) => e.type === 'press');
      return seen.length > before ? seen : null;
    },
    5000,
    'tmux to deliver the press to the program',
  );
  return presses[presses.length - 1];
}

module.exports = { gridOf, clickCell };
