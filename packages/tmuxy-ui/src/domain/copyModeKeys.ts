import { isWordCell, rowCells, textWidth, type CopyModeState } from './copyMode';
import { jumpToPrompt } from './promptMarks';
import type { CellLine } from './wireCells';

export type CopyModeAction = 'yank' | 'exit' | null;

interface CopyModeKeyResult {
  state: Partial<CopyModeState>;
  action: CopyModeAction;
}

function findNextWord(
  lines: Map<number, CellLine>,
  row: number,
  col: number,
  totalLines: number,
): { row: number; col: number } {
  let r = row;
  let c = col;
  const text = rowCells(lines.get(r));

  while (c < text.length && isWordCell(text[c])) c++;
  while (c < text.length && !isWordCell(text[c])) c++;

  if (c < text.length) return { row: r, col: c };

  r++;
  while (r < totalLines) {
    const nextText = rowCells(lines.get(r));
    const firstWord = nextText.findIndex(isWordCell);
    if (firstWord >= 0) return { row: r, col: firstWord };
    r++;
  }

  return { row, col };
}

function findPrevWord(
  lines: Map<number, CellLine>,
  row: number,
  col: number,
): { row: number; col: number } {
  let r = row;
  let c = col - 1;

  if (c < 0) {
    r--;
    if (r < 0) return { row: 0, col: 0 };
    const text = rowCells(lines.get(r));
    c = text.length - 1;
  }

  const text = rowCells(lines.get(r));

  while (c >= 0 && !isWordCell(text[c])) c--;
  while (c > 0 && isWordCell(text[c - 1])) c--;

  if (c >= 0) return { row: r, col: c };

  return { row: r, col: 0 };
}

function findWordEnd(
  lines: Map<number, CellLine>,
  row: number,
  col: number,
  totalLines: number,
): { row: number; col: number } {
  let r = row;
  let c = col + 1;
  const text = rowCells(lines.get(r));

  while (c < text.length && !isWordCell(text[c])) c++;
  while (c < text.length - 1 && isWordCell(text[c + 1])) c++;

  if (c < text.length) return { row: r, col: c };

  r++;
  while (r < totalLines) {
    const nextText = rowCells(lines.get(r));
    const firstWord = nextText.findIndex(isWordCell);
    if (firstWord >= 0) {
      c = firstWord;
      while (c < nextText.length - 1 && isWordCell(nextText[c + 1])) c++;
      return { row: r, col: c };
    }
    r++;
  }

  return { row, col };
}

/** A first `g` waits in the copy-mode record for the second; any other key ends the wait. */
export function handleCopyModeKey(
  key: string,
  ctrlKey: boolean,
  shiftKey: boolean,
  state: CopyModeState,
): CopyModeKeyResult {
  const result = resolveCopyModeKey(key, ctrlKey, shiftKey, state);
  if (state.pendingG && result.state.pendingG === undefined) {
    return { ...result, state: { ...result.state, pendingG: false } };
  }
  return result;
}

function resolveCopyModeKey(
  key: string,
  ctrlKey: boolean,
  shiftKey: boolean,
  state: CopyModeState,
): CopyModeKeyResult {
  // Browsers may send a lowercase key with shiftKey (key='v' for 'V').
  const effectiveKey = shiftKey && key.length === 1 && /[a-z]/.test(key) ? key.toUpperCase() : key;

  const {
    cursorRow,
    cursorCol,
    width,
    totalLines,
    scrollTop,
    height,
    selectionMode,
    selectionAnchor,
    lines,
  } = state;
  let newRow = cursorRow;
  let newCol = cursorCol;
  let newScrollTop = scrollTop;
  let newSelectionMode = selectionMode;
  let newSelectionAnchor = selectionAnchor;
  let action: CopyModeAction = null;

  if (ctrlKey) {
    switch (effectiveKey) {
      case 'u':
        newRow = Math.max(0, cursorRow - Math.floor(height / 2));
        break;
      case 'd':
        newRow = Math.min(totalLines - 1, cursorRow + Math.floor(height / 2));
        break;
      case 'b':
        newRow = Math.max(0, cursorRow - height);
        break;
      case 'f':
        newRow = Math.min(totalLines - 1, cursorRow + height);
        break;
      default:
        return { state: {}, action: null };
    }
  } else {
    switch (effectiveKey) {
      case 'h':
      case 'ArrowLeft':
        newCol = Math.max(0, cursorCol - 1);
        break;
      case 'j':
      case 'ArrowDown':
        newRow = Math.min(totalLines - 1, cursorRow + 1);
        break;
      case 'k':
      case 'ArrowUp':
        newRow = Math.max(0, cursorRow - 1);
        break;
      case 'l':
      case 'ArrowRight':
        newCol = Math.min(width - 1, cursorCol + 1);
        break;
      case 'PageUp':
        newRow = Math.max(0, cursorRow - height);
        break;
      case 'PageDown':
        newRow = Math.min(totalLines - 1, cursorRow + height);
        break;

      case '0':
      case 'Home':
        newCol = 0;
        break;
      case '$':
      case 'End': {
        const len = textWidth(lines.get(cursorRow));
        newCol = len > 0 ? len - 1 : 0;
        break;
      }

      case 'w': {
        const pos = findNextWord(lines, cursorRow, cursorCol, totalLines);
        newRow = pos.row;
        newCol = pos.col;
        break;
      }
      case 'b': {
        const pos = findPrevWord(lines, cursorRow, cursorCol);
        newRow = pos.row;
        newCol = pos.col;
        break;
      }
      case 'e': {
        const pos = findWordEnd(lines, cursorRow, cursorCol, totalLines);
        newRow = pos.row;
        newCol = pos.col;
        break;
      }

      // Space starts a char selection, as in tmux's vi copy mode.
      case ' ':
      case 'v':
        if (selectionMode === 'char') {
          newSelectionMode = null;
          newSelectionAnchor = null;
        } else {
          newSelectionMode = 'char';
          newSelectionAnchor = { row: cursorRow, col: cursorCol };
        }
        break;
      case 'V':
        if (selectionMode === 'line') {
          newSelectionMode = null;
          newSelectionAnchor = null;
        } else {
          newSelectionMode = 'line';
          newSelectionAnchor = { row: cursorRow, col: cursorCol };
        }
        break;

      case 'y':
        if (selectionMode) {
          action = 'yank';
        }
        break;
      // tmux's Enter is copy-selection-and-cancel.
      case 'Enter':
        action = selectionMode ? 'yank' : 'exit';
        break;

      case 'g':
        if (state.pendingG) {
          newRow = 0;
          newCol = 0;
        } else {
          return { state: { pendingG: true }, action: null };
        }
        break;
      case 'G':
        newRow = totalLines - 1;
        newCol = 0;
        break;

      case 'H':
        newRow = scrollTop;
        break;
      case 'M':
        newRow = scrollTop + Math.floor(height / 2);
        break;
      case 'L':
        newRow = scrollTop + height - 1;
        break;

      case 'q':
      case 'Escape':
        action = 'exit';
        break;

      // The shell's previous and next prompt (OSC 133).
      case '[':
      case ']': {
        const jump = jumpToPrompt(state, effectiveKey === '[' ? 'previous' : 'next');
        return { state: jump?.kind === 'move' ? jump.state : {}, action: null };
      }

      default:
        return { state: {}, action: null };
    }
  }

  // As in tmux, the cursor is clamped to the terminal, not the content: it moves
  // freely across empty lines and trailing whitespace.
  newRow = Math.max(0, Math.min(totalLines - 1, newRow));
  newCol = Math.max(0, Math.min(width - 1, newCol));

  if (newRow < newScrollTop) {
    newScrollTop = newRow;
  } else if (newRow >= newScrollTop + height) {
    newScrollTop = newRow - height + 1;
  }
  newScrollTop = Math.max(0, Math.min(totalLines - height, newScrollTop));

  return {
    state: {
      cursorRow: newRow,
      cursorCol: newCol,
      scrollTop: newScrollTop,
      selectionMode: newSelectionMode,
      selectionAnchor: newSelectionAnchor,
    },
    action,
  };
}
