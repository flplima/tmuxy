/**
 * The browser's copy over the live screen, from the rows the server sends:
 * a row's wrap mark becomes `data-wrapped` on its line, and the copy joins
 * only those rows. A rule as wide as the pane keeps its line break.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Terminal } from '../../../components/terminal/Terminal';
import type { CellLine } from '../../../domain/wireCells';
import { terminalTextOf } from '../nativeSelection';
import { WRAP_ROWS_WIDTH, wireWrapRows } from '../../../test/cellRows';
import { cellLine } from '../../../test/model';

afterEach(cleanup);

/** What a drag from the start of row `from` to the end of row `to` copies. */
function copied(content: CellLine[], width: number, from: number, to: number): string | null {
  const { container } = render(
    <Terminal content={content} width={width} height={content.length} selectable />,
  );
  const lines = container.querySelectorAll('.terminal-line');
  const range = document.createRange();
  range.setStart(lines[from], 0);
  range.setEnd(lines[to], lines[to].childNodes.length);
  return terminalTextOf(range);
}

describe('copying rows of the live screen', () => {
  const rows = wireWrapRows();

  it('keeps the line break after a rule as wide as the pane', () => {
    expect(copied(rows, WRAP_ROWS_WIDTH, 0, 1)).toBe('====================\nNEXT_LINE');
  });

  it('joins a path the server says ran on into the next row', () => {
    expect(copied(rows, WRAP_ROWS_WIDTH, 2, 4)).toBe('/srv/data/archive/2024/q3-report.csv\n$');
  });

  it('joins a full row the server said nothing of, by its length', () => {
    expect(copied([cellLine('0123456789'), cellLine('abc')], 10, 0, 1)).toBe('0123456789abc');
  });
});
