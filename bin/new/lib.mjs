/**
 * What the scaffolds share. A scaffold reads every file it will change, edits
 * the text in memory, and writes only once every edit has found its place, so a
 * refusal leaves the tree untouched.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { catalogRows } from '../ci/features-catalog.mjs';
import { mcpTools, readCell, TOOLS_SOURCE } from '../ci/features-mcp.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_BYTES = 20000;

export class ScaffoldError extends Error {}

export function workspace(root) {
  const edits = new Map();
  const read = (rel) => edits.get(rel) ?? fs.readFileSync(path.join(root, rel), 'utf8');
  return {
    read,
    exists: (rel) => edits.has(rel) || fs.existsSync(path.join(root, rel)),
    write: (rel, text) => edits.set(rel, text),
    /** Put `block` right before the first match of `anchor` found from `from` on. */
    insertBefore(rel, anchor, block, from = 0) {
      const text = read(rel);
      const match = anchor.exec(text.slice(from));
      if (!match) throw new ScaffoldError(`${rel}: found no place matching ${anchor}`);
      const at = from + match.index;
      edits.set(rel, text.slice(0, at) + block + text.slice(at));
    },
    commit() {
      for (const [rel, text] of edits) {
        const bytes = Buffer.byteLength(text);
        if (bytes > MAX_BYTES)
          throw new ScaffoldError(
            `${rel} would be ${bytes} bytes, over the ${MAX_BYTES} cap: split it first`,
          );
      }
      for (const [rel, text] of edits) fs.writeFileSync(path.join(root, rel), text);
      return [...edits.keys()];
    },
  };
}

/** The `MCP` cell for a new row: a served tool, or `no: <reason>`. Never undecided. */
export function mcpCell(files, value) {
  if (!value)
    throw new ScaffoldError('--mcp is required: the MCP tool that does it, or "no: <reason>"');
  const cell = value.startsWith('no:') ? value : `\`${value}\``;
  const parsed = readCell(cell);
  const served = mcpTools(files.read(TOOLS_SOURCE));
  if (parsed?.reason) {
    if (parsed.reason.includes('|')) throw new ScaffoldError('the reason cannot hold a |');
    return cell;
  }
  if (parsed?.tools?.every((tool) => served.has(tool))) return cell;
  throw new ScaffoldError(
    `--mcp "${value}" is neither "no: <reason>" nor a tool of ${TOOLS_SOURCE} ` +
      `(${[...served].join(', ')})`,
  );
}

/** Free text bound for a table cell or a one-line comment. */
export function oneLine(flag, value) {
  if (!value?.trim() || /[\n|`]/.test(value))
    throw new ScaffoldError(`${flag} is required: one line, without | or backticks`);
  return value.trim();
}

/**
 * Add a catalog row after the last one of the table whose ids start with
 * `prefix`, with the next free number. `cells` is keyed by column title; a
 * column it leaves out is `—`. Returns the new id.
 */
export function addFeatureRow(files, doc, prefix, cells) {
  const text = files.read(doc);
  const ids = new RegExp(`^${prefix}(\\d+)$`);
  const rows = catalogRows([[doc, text]]).filter((row) => ids.test(row.id));
  if (rows.length === 0) throw new ScaffoldError(`${doc}: no ${prefix} rows to add to`);
  const id = `${prefix}${Math.max(...rows.map((row) => Number(ids.exec(row.id)[1]))) + 1}`;
  const lines = text.split('\n');
  const last = rows.at(-1).line - 1;
  let head = last;
  while (lines[head - 1]?.startsWith('|')) head -= 1;
  const titles = lines[head]
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((title) => title.trim());
  const row = titles.map((title) => (title === 'Id' ? id : (cells[title] ?? '—')));
  lines.splice(last + 1, 0, `| ${row.join(' | ')} |`);
  files.write(doc, lines.join('\n'));
  return id;
}

/**
 * Run a scaffold from the command line: parse its flags, write its files, and
 * print what is left to do by hand.
 */
export function main(metaUrl, { usage, options, scaffold }) {
  if (process.argv[1] !== fileURLToPath(metaUrl)) return;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { ...options, root: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
    if (values.help) {
      console.log(usage);
      return;
    }
    const { written, steps } = scaffold(values.root ?? REPO, positionals, values);
    console.log(`Wrote:\n${written.map((file) => `  ${file}`).join('\n')}`);
    console.log(`\nLeft to do by hand:\n${steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`);
  } catch (error) {
    if (!(error instanceof ScaffoldError) && !error.code?.startsWith('ERR_PARSE_ARGS')) throw error;
    console.error(`${error.message}\n\n${usage}`);
    process.exitCode = 2;
  }
}
