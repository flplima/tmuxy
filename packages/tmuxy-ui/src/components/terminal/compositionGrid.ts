/// <reference lib="es2022.intl" />
import { isWrappedRow } from '../../domain/copyMode';
import type { CellLine } from '../../domain/wireCells';
import type { ImeComposition } from '../../infra/dom/imeComposition';
import { isWideChar } from './terminalShared';

const blank = { c: ' ' };
const marked = { underline: true };
const segmenter =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

function* graphemes(text: string) {
  if (segmenter) yield* segmenter.segment(text);
  else {
    let index = 0;
    for (const segment of text) {
      yield { segment, index };
      index += segment.length;
    }
  }
}

/** The rest of the logical line can span several physical tmux rows. */
function lineSuffix(lines: CellLine[], x: number, y: number, width: number) {
  const suffix = lines[y].slice(x);
  let following = y + 1;
  while (following < lines.length && isWrappedRow(lines[following - 1], width)) {
    suffix.push(...lines[following++]);
  }
  return { suffix, following };
}

function emptyRow(row: CellLine) {
  return !row.some((cell) => cell.c.trim() || cell.s);
}

function fitRows(lines: CellLine[], rows: CellLine[], y: number, next: number) {
  // A shell can wrap into empty rows. A pinned footer needs room above it.
  while (next < y + rows.length && next < lines.length && emptyRow(lines[next])) next++;
  return [...lines.slice(0, y), ...rows, ...lines.slice(next)];
}

/** Insert the unconfirmed text into a display copy. The application still owns the committed grid. */
export function compositionGrid(
  lines: CellLine[],
  x: number,
  y: number,
  width: number,
  composition: ImeComposition,
) {
  const rows: CellLine[] = [lines[y].slice(0, x)];
  let row = rows[0];
  while (row.length < x) row.push(blank);

  function wrap() {
    row = [];
    rows.push(row);
  }
  function fit(cells: number) {
    if (row.length && row.length + cells > width) wrap();
  }
  let caretX = x;
  let caretY = y;
  for (const { segment, index } of graphemes(composition.text)) {
    const wide = width > 1 && isWideChar(segment);
    const newline = /[\r\n]/.test(segment);
    if (!newline) fit(wide ? 2 : 1);
    if (index <= composition.offset) {
      caretX = row.length;
      caretY = y + rows.length - 1;
    }
    if (newline) wrap();
    else {
      row.push({ c: segment, s: marked });
      if (wide) row.push({ c: ' ', s: marked });
    }
  }
  if (composition.offset >= composition.text.length) {
    fit(1);
    caretX = row.length;
    caretY = y + rows.length - 1;
  }

  // Original cells retain their style and wide-character continuations when displaced.
  const { suffix, following } = lineSuffix(lines, x, y, width);
  for (let i = 0; i < suffix.length; i++) {
    const cell = suffix[i];
    const pair = isWideChar(cell.c) && suffix[i + 1]?.c.trim() === '';
    fit(pair ? 2 : 1);
    row.push(cell);
    if (pair) row.push(suffix[++i]);
  }

  const result = fitRows(lines, rows, y, following);
  const overflow = Math.max(0, result.length - lines.length);
  const top = Math.min(overflow, Math.max(Math.min(y, overflow), caretY - lines.length + 1));
  return { lines: result.slice(top, top + lines.length), x: caretX, y: caretY - top };
}
