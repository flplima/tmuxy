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
const FILE = new URL('../../../protocol-fixtures/cell_rows.json', import.meta.url).pathname.replace(
  /^\/@fs/,
  '',
);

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
