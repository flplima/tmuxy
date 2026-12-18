/**
 * Rows exactly as the server sends them, written by the Rust side
 * (`tmuxy-core/src/host/protocol_fixtures.rs`, `cell_rows.json`): text whose
 * cells are not one UTF-16 unit and one column each. A wide character's
 * second column is a cell of its own holding no text. Tests of copy, search
 * and words read these rather than hand-built rows, so they hold the wire.
 *
 * Regenerate with:
 *   UPDATE_PROTOCOL_FIXTURES=1 cargo test -p tmuxy-core protocol_fixtures
 */

import { readFileSync } from 'node:fs';
import type { CellLine } from '../domain/wireCells';

/** Vite serves modules under an `/@fs` prefix; `fs` wants the real path. */
const path = (url: URL) => url.pathname.replace(/^\/@fs/, '');
const FILE = path(new URL('../../../protocol-fixtures/cell_rows.json', import.meta.url));
const WRAP_FILE = path(new URL('../../../protocol-fixtures/wrap_rows.json', import.meta.url));

export type WireRowName =
  | 'cjk'
  | 'cjk_search'
  | 'emoji'
  | 'emoji_vs16'
  | 'flag'
  | 'combining'
  | 'wide_combining';

let rows: Record<WireRowName, CellLine> | undefined;

/** The row the server sends for one line of the corpus (`cjk` is `日本語abc`). */
export function wireRow(name: WireRowName): CellLine {
  rows ??= JSON.parse(readFileSync(FILE, 'utf8')) as Record<WireRowName, CellLine>;
  return rows[name];
}

/** The width the wrap rows were made at. */
export const WRAP_ROWS_WIDTH = 20;

/**
 * Rows the server sends at 20 columns (`wrap_rows.json`): a rule as wide as
 * the pane and the line after it, which do not join; a path that ran on into
 * the next row; then `$`. A row that reaches the last column says on its last
 * cell whether it wrapped (`w`).
 */
export function wireWrapRows(): CellLine[] {
  return JSON.parse(readFileSync(WRAP_FILE, 'utf8')) as CellLine[];
}
