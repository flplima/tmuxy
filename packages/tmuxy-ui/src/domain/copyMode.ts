import type { CellLine } from './wireCells';

/**
 * `scroll`: the view a wheel gesture opens, with the browser's own selection.
 * tmux is told nothing — the pane is not `in_mode` — so the application keeps
 * running.
 *
 * `copy`: tmux's copy mode (`prefix [`), the pane really `in_mode`; the client
 * draws the cursor and resolves vi motions against it. See docs/COPY-MODE.md.
 */
export type ScrollbackMode = 'scroll' | 'copy';

/** `down` runs towards newer lines (`/`), `up` towards older ones (`?`). */
export type SearchDir = 'down' | 'up';

export interface SearchQuery {
  dir: SearchDir;
  query: string;
}

/** A match on one row: its first cell and how many cells it covers. */
export interface SearchMatch {
  row: number;
  col: number;
  len: number;
}

/** What copy mode's search holds. */
export interface CopySearch {
  /** The prompt is open and edits this. */
  prompt?: SearchQuery;
  /** What `n` and `N` repeat. */
  last?: SearchQuery;
  /** The current match, highlighted. */
  match?: SearchMatch;
  /** The last run found nothing; the prompt area says so until it is cleared. */
  notFound?: boolean;
  /** Waiting for the rest of the history to load before it runs. */
  pending?: SearchQuery;
}

export interface CopyModeState {
  mode: ScrollbackMode;
  /** Keyed by absolute row. */
  lines: Map<number, CellLine>;
  /** historySize + height */
  totalLines: number;
  historySize: number;
  /** [startRow, endRow] pairs, inclusive. */
  loadedRanges: Array<[number, number]>;
  loading: boolean;
  width: number;
  height: number;
  /** Absolute row (0 = first history line). */
  cursorRow: number;
  cursorCol: number;
  selectionMode: 'char' | 'line' | null;
  selectionAnchor: { row: number; col: number } | null;
  /** Absolute row at the top of the viewport. */
  scrollTop: number;
  /**
   * The rows the shell's prompts start on (OSC 133), ascending. Absent until
   * tmux has answered; empty for a shell that marks none.
   */
  promptRows?: number[];
  /** A first `g` was typed; a second one goes to the top (`gg`). */
  pendingG?: boolean;
  /** The `/` `?` search: its prompt, last query, current match. */
  search?: CopySearch;
  /** Applied on the first chunk load; visible-relative row. */
  pendingSelection?: { mode: 'char' | 'line'; row: number; col: number };
  /**
   * A word to select once its row has loaded (visible-relative row): a finger's
   * hold selects the word under it as it opens copy mode, before any line is
   * there to read.
   */
  pendingWordSelection?: { row: number; col: number; broad?: boolean };
  /**
   * Select every row once the history lands. A select-all issued as the view
   * opens cannot know where history ends — `totalLines` is the pane's own
   * guess until the first chunk answers with the real `history_size` — so the
   * selection is re-laid over the true extent when it does.
   */
  pendingSelectAll?: boolean;
  /**
   * When the selection was copied. tmux has already left its mode; the view
   * stays for the copy flash (COPY_FLASH_MS) so the copied text blinks where it
   * was, then closes.
   */
  copiedAt?: number;
  /**
   * tmux has reported `in_mode` for THIS record. Set by the reconciliation
   * when a pane snapshot shows the mode on; never set by `ENTER_COPY_MODE`
   * itself, which only asks tmux to enter.
   *
   * What it guards: "tmux left copy mode" is only evidence about this record
   * once tmux has been seen in it. A record opened right after the previous
   * one closed is otherwise killed by the snapshot that merely reports the
   * PREVIOUS exit — the `-X cancel` landing a round trip late — and the view
   * vanishes under the user's hands.
   */
  tmuxSeen?: boolean;
}

/**
 * The scrollback row a pointer event names. A row inside the viewport is
 * counted from the top of the screen and lands at `scrollTop + row`; one at
 * or past the viewport's height — a row the caller already resolved, a
 * selection carried over from before the history loaded — is absolute as it
 * is. `relative` forces the first reading.
 */
export function toAbsoluteRow(state: CopyModeState, row: number, relative?: boolean): number {
  return relative || row < state.height ? state.scrollTop + row : row;
}

/**
 * A row's text cell by cell. A cell holds a whole grapheme (an emoji, a letter
 * with its combining marks), so an index here is a column; an offset into the
 * row joined as one string is not. A wide character's second column is a cell
 * of its own holding no text (`''`), so a join of these is the printed text.
 */
export function rowCells(line: CellLine | undefined): string[] {
  return line ? line.map((c) => c.c) : [];
}

/** Whether a cell is part of a word: a letter or digit of any script, or `_`. */
function isWordCell(cell: string): boolean {
  return /[\p{L}\p{N}_]/u.test(cell);
}

/** For each column of a row, whether it is in a word; a wide character's second column is as its first. */
export function wordColumns(line: CellLine | undefined): boolean[] {
  const word: boolean[] = [];
  rowCells(line).forEach((cell, i) =>
    word.push(cell === '' && i > 0 ? word[i - 1] : isWordCell(cell)),
  );
  return word;
}

/** The column the character at `col` starts at: a wide character's second column gives its first. */
export function charStart(line: CellLine | undefined, col: number): number {
  return col > 0 && line?.[col]?.c === '' ? col - 1 : col;
}

/** Whether `(line, col)` holds a non-blank character (a wide character's second column counts as its first). */
export function hasTextAtCell(line: CellLine | undefined, col: number): boolean {
  if (!line || col < 0 || col >= line.length) return false;
  const cell = line[charStart(line, col)]?.c;
  return cell !== undefined && cell.trim() !== '';
}

/** How many columns a row's text covers, its trailing blanks left out. */
export function textWidth(line: CellLine | undefined): number {
  const cells = rowCells(line);
  let width = cells.length;
  while (width > 0 && cells[width - 1].trim() === '') width--;
  return width;
}

/** As vi does, the cursor never sits past a row's last character (0 on an empty row). */
export function clampColToLine(state: CopyModeState, row: number, col: number): number {
  const width = textWidth(state.lines.get(row));
  return width > 0 ? Math.min(col, width - 1) : 0;
}

/**
 * Whether a physical row runs on into the next one with no line break: a
 * soft wrap, which tmux tracks per line.
 *
 * The backend trims trailing blank cells from a row that ended, so only a
 * row whose content reached the last column keeps all `width` cells, and
 * only such a row can have wrapped. Its last cell says whether it did
 * (`w`): a rule drawn to the edge and then a newline did not. A full row
 * that says nothing is taken as wrapped.
 */
export function isWrappedRow(line: CellLine | undefined, width: number): boolean {
  return !!line && width > 0 && line.length >= width && line[line.length - 1]?.w !== false;
}

export interface CellPos {
  row: number;
  col: number;
}

function orderedEnds(a: CellPos, b: CellPos): [CellPos, CellPos] {
  return a.row > b.row || (a.row === b.row && a.col > b.col) ? [b, a] : [a, b];
}

/** The inclusive columns a selection covers on each row; null for a row outside it. */
export function selectionColumns(
  anchor: CellPos,
  cursor: CellPos,
  width: number,
  lineMode = false,
): (row: number) => { startCol: number; endCol: number } | null {
  const [start, end] = orderedEnds(anchor, cursor);
  return (row) => {
    if (row < start.row || row > end.row) return null;
    if (lineMode) return { startCol: 0, endCol: width - 1 };
    return {
      startCol: row === start.row ? start.col : 0,
      endCol: row === end.row ? end.col : width - 1,
    };
  };
}

/**
 * Rows that wrapped are joined to the next without a newline, so a selection
 * spanning a wrapped logical line copies as one line.
 */
export function extractSelectedText(state: CopyModeState): string {
  const { selectionAnchor, selectionMode, cursorRow, cursorCol, lines, width } = state;

  if (!selectionAnchor || !selectionMode) return '';

  const [start, end] = orderedEnds(selectionAnchor, { row: cursorRow, col: cursorCol });
  const { row: startRow, col: startCol } = start;
  const { row: endRow, col: endCol } = end;

  let output = '';

  for (let row = startRow; row <= endRow; row++) {
    const line = lines.get(row);
    const cells = rowCells(line);

    let segment: string;
    if (selectionMode === 'line' || (row !== startRow && row !== endRow)) {
      segment = cells.join('');
    } else if (startRow === endRow) {
      segment = cells.slice(startCol, endCol + 1).join('');
    } else if (row === startRow) {
      segment = cells.slice(startCol).join('');
    } else {
      segment = cells.slice(0, endCol + 1).join('');
    }

    if (row < endRow && isWrappedRow(line, width)) {
      output += segment;
    } else {
      output += segment.trimEnd();
      if (row < endRow) output += '\n';
    }
  }

  return output;
}

export function mergeScrollbackChunk(
  existingLines: Map<number, import('./wireCells').CellLine>,
  existingRanges: Array<[number, number]>,
  cells: import('./wireCells').PaneContent,
  historySize: number,
  tmuxStart: number,
  tmuxEnd: number,
): {
  lines: Map<number, import('./wireCells').CellLine>;
  loadedRanges: Array<[number, number]>;
} {
  const newLines = new Map(existingLines);

  // tmux offsets: negative = history, 0 = first visible line. Absolute rows:
  // 0 = first history line. tmux clamps -S to the start of history, so the
  // actual start may differ from the requested one.
  const actualTmuxStart = Math.max(tmuxStart, -(historySize as number));
  for (let i = 0; i < cells.length; i++) {
    const tmuxOffset = actualTmuxStart + i;
    const absoluteRow = historySize + tmuxOffset;
    if (absoluteRow >= 0) {
      newLines.set(absoluteRow, cells[i]);
    }
  }

  const absStart = Math.max(0, historySize + actualTmuxStart);
  const absEnd = Math.min(historySize + tmuxEnd, absStart + cells.length - 1);

  const newRanges = mergeRanges([...existingRanges, [absStart, absEnd]]);

  return { lines: newLines, loadedRanges: newRanges };
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length === 0) return [];
  const sorted = ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    if (sorted[i][0] <= last[1] + 1) {
      last[1] = Math.max(last[1], sorted[i][1]);
    } else {
      merged.push(sorted[i]);
    }
  }

  return merged;
}

export function isRowLoaded(ranges: Array<[number, number]>, row: number): boolean {
  return ranges.some(([start, end]) => row >= start && row <= end);
}

/**
 * Re-key loaded rows after tmux reports a different `history_size`. A row's
 * absolute index is `history_size + <tmux offset>`, and a view opened before
 * `history_size` finished syncing keyed its rows against nearly zero.
 */
export function shiftScrollbackRows(
  lines: Map<number, CellLine>,
  loadedRanges: Array<[number, number]>,
  diff: number,
): { lines: Map<number, CellLine>; loadedRanges: Array<[number, number]> } {
  if (diff === 0) return { lines, loadedRanges };
  const shifted = new Map<number, CellLine>();
  for (const [row, line] of lines) {
    const moved = row + diff;
    if (moved >= 0) shifted.set(moved, line);
  }
  const ranges = loadedRanges
    .map(([start, end]): [number, number] => [start + diff, end + diff])
    .filter(([, end]) => end >= 0)
    .map(([start, end]): [number, number] => [Math.max(0, start), end]);
  return { lines: shifted, loadedRanges: ranges };
}

/**
 * The first span of rows in `0..totalLines-1` no loaded range covers, or null.
 * Select-all keeps asking until there is none: a selection over the whole
 * scrollback has to be backed by rows everywhere, or the copy loses its middle.
 */
export function firstUnloadedGap(
  loadedRanges: Array<[number, number]>,
  totalLines: number,
): [number, number] | null {
  if (totalLines <= 0) return null;
  const sorted = [...loadedRanges].sort((a, b) => a[0] - b[0]);
  let row = 0;
  for (const [start, end] of sorted) {
    if (start > row) return [row, Math.min(start - 1, totalLines - 1)];
    row = Math.max(row, end + 1);
    if (row >= totalLines) return null;
  }
  return row <= totalLines - 1 ? [row, totalLines - 1] : null;
}

/** The tmux start/end offsets of the chunk to fetch next, or null. */
export function getNeededChunk(
  scrollTop: number,
  height: number,
  loadedRanges: Array<[number, number]>,
  historySize: number,
  totalLines: number,
  chunkSize: number = 200,
): { start: number; end: number } | null {
  const THRESHOLD = 50;
  const viewStart = scrollTop;
  const viewEnd = scrollTop + height - 1;

  // A viewport in an unloaded gap (the scrollbar dragged to the middle).
  if (!isViewportLoaded(loadedRanges, viewStart, viewEnd)) {
    const center = Math.floor((viewStart + viewEnd) / 2);
    const halfChunk = Math.floor(chunkSize / 2);
    const newStart = Math.max(0, center - halfChunk);
    const newEnd = Math.min(totalLines - 1, center + halfChunk);
    return {
      start: newStart - historySize,
      end: newEnd - historySize,
    };
  }

  if (loadedRanges.length > 0) {
    const firstLoaded = loadedRanges[0][0];
    if (scrollTop < firstLoaded + THRESHOLD && firstLoaded > 0) {
      const newStart = Math.max(0, firstLoaded - chunkSize);
      const newEnd = firstLoaded - 1;
      return {
        start: newStart - historySize,
        end: newEnd - historySize,
      };
    }

    const lastLoaded = loadedRanges[loadedRanges.length - 1][1];
    if (scrollTop + height > lastLoaded - THRESHOLD && lastLoaded < totalLines - 1) {
      const newStart = lastLoaded + 1;
      const newEnd = Math.min(totalLines - 1, lastLoaded + chunkSize);
      return {
        start: newStart - historySize,
        end: newEnd - historySize,
      };
    }
  }

  return null;
}

function isViewportLoaded(
  loadedRanges: Array<[number, number]>,
  viewStart: number,
  viewEnd: number,
): boolean {
  if (loadedRanges.length === 0) return false;
  let cursor = viewStart;
  for (const [start, end] of loadedRanges) {
    if (start > cursor) return false;
    if (end >= viewEnd) return true;
    if (end >= cursor) cursor = end + 1;
  }
  return cursor > viewEnd;
}
