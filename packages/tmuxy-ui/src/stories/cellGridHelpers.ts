/**
 * Cell-grid geometry, in cells, shared by the stories and the E2E suite
 * (tests/helpers/cell-grid.js loads this file through Node's own loader and
 * rebuilds `cellWidthOf` and `runCells` in the page from their source): erasable
 * TypeScript only, and those two self-contained.
 */

/** Resolve once the webfont is in and the post-load re-measure has painted. */
export async function cellGridReady(): Promise<void> {
  await document.fonts.ready;
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
}

/** The snapped cell width `grid` publishes as `--cell-w`, in CSS px. */
export function cellWidthOf(grid: HTMLElement): number {
  const w = parseFloat(getComputedStyle(grid).getPropertyValue('--cell-w'));
  if (!(w > 0)) throw new Error(`--cell-w not published on ${grid.className} (got "${w}")`);
  return w;
}

/**
 * Geometry of one rendered run, in cells, relative to its line's left edge.
 * `box` is the span's own box (pinned to an exact cell count); `ink` is the
 * inline box of the text inside it — the glyph advance — which for a wide
 * character exceeds the box and spills into the continuation cell.
 */
export function runCells(
  span: HTMLElement,
  cellW: number,
): { start: number; box: number; ink: number } {
  const line = span.closest('.terminal-line') as HTMLElement;
  const left = line.getBoundingClientRect().left;
  const r = span.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(span);
  const ink = range.getBoundingClientRect().width;
  return { start: (r.left - left) / cellW, box: r.width / cellW, ink: ink / cellW };
}

/** The range over `[from, to)` of a row's text, in UTF-16 units. */
export function textRange(line: HTMLElement, from: number, to: number): Range {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let seen = 0;
  let placedStart = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = seen + (node.nodeValue ?? '').length;
    if (!placedStart && from < end) {
      range.setStart(node, from - seen);
      placedStart = true;
    }
    if (placedStart && to <= end) {
      range.setEnd(node, to - seen);
      return range;
    }
    seen = end;
  }
  throw new Error(`the row has no text ${from}..${to} (it has ${seen} units)`);
}
