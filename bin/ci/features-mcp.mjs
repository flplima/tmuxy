import fs from 'node:fs';
import path from 'node:path';
import { catalogRows, featureDocs } from './features-catalog.mjs';

/**
 * MCP parity. Every row of docs/FEATURES*.md says in its `MCP` cell how an
 * MCP client reaches the capability:
 *
 *   - the tool or tools that do it, as `pane_split`;
 *   - `no: <reason>` when it is deliberately not a tool;
 *   - `—` while nobody has decided. Those rows are counted, and the count
 *     (`mcpUndecided` in ratchets.json) can only go down.
 *
 * A tool tmuxy-server serves that no row names fails, and so does a row naming
 * a tool the server does not have.
 */

export const TOOLS_SOURCE = 'packages/tmuxy-server/src/mcp/tools.rs';
const RATCHETS = 'bin/ci/ratchets.json';

/** The tool names the server's `TOOLS` table declares. */
export function mcpTools(source) {
  return new Set([...source.matchAll(/^ +name: "([a-z_]+)",$/gm)].map((m) => m[1]));
}

/** `{tools}`, `{reason}`, `{undecided}`, or null for a cell that says none of them. */
export function readCell(cell) {
  if (cell === '—') return { undecided: true };
  const reason = cell.match(/^no: (\S.*)$/);
  if (reason) return { reason: reason[1] };
  if (/^`[a-z_]+`( `[a-z_]+`)*$/.test(cell)) {
    return { tools: cell.split(' ').map((t) => t.slice(1, -1)) };
  }
  return null;
}

export function checkFeaturesMcp(root, addError) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const rows = catalogRows(featureDocs(root));
  if (rows.length === 0) return;
  const served = mcpTools(read(TOOLS_SOURCE));
  const named = new Set();
  const undecided = [];
  for (const row of rows) {
    const at = `[features-mcp] ${row.doc}:${row.line} ${row.id}`;
    const cell = row.mcp === null ? null : readCell(row.mcp);
    if (!cell) {
      addError(
        `${at}: the MCP cell must be the tool(s) as \`pane_split\`, \`no: <reason>\`, or — ` +
          `(counted as undecided); got ${row.mcp === null ? 'no MCP column' : `"${row.mcp}"`}.`,
      );
      continue;
    }
    if (cell.undecided) undecided.push(row.id);
    for (const tool of cell.tools ?? []) {
      named.add(tool);
      if (!served.has(tool))
        addError(`${at} names the MCP tool \`${tool}\`, which ${TOOLS_SOURCE} does not have.`);
    }
  }
  const unlisted = [...served].filter((tool) => !named.has(tool));
  if (unlisted.length)
    addError(
      `[features-mcp] MCP tool(s) with no row in docs/FEATURES*.md: ${unlisted.join(', ')}. ` +
        'Name each in the MCP column of the row for its capability.',
    );

  const limit = JSON.parse(read(RATCHETS)).mcpUndecided;
  if (undecided.length > limit) {
    addError(
      `[features-mcp] ${undecided.length} rows leave MCP undecided, over the ${limit} allowed ` +
        `(${RATCHETS}): ${undecided.join(', ')}. Give the new row a tool or \`no: <reason>\`.`,
    );
  } else if (undecided.length < limit) {
    addError(
      `[features-mcp] only ${undecided.length} rows leave MCP undecided, under the ${limit} ` +
        `allowed: lower mcpUndecided in ${RATCHETS} to ${undecided.length}, so it stays down.`,
    );
  }
}
