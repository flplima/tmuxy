import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFeaturesMcp, mcpTools, readCell, TOOLS_SOURCE } from './features-mcp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const errorsIn = (root) => {
  const errors = [];
  checkFeaturesMcp(root, (e) => errors.push(e));
  return errors.join('\n');
};

describe('MCP parity', () => {
  let root;
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const catalog = (...rows) =>
    write(
      'docs/FEATURES.md',
      [
        '| Id | Menu | CLI | MCP |',
        '| --- | --- | --- | --- |',
        ...rows.map(([id, cell]) => `| ${id} | — | — | ${cell} |`),
      ].join('\n'),
    );

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'features-mcp-'));
    write(TOOLS_SOURCE, '    Tool {\n        name: "pane_kill",\n    },\n');
    write('bin/ci/ratchets.json', '{"mcpUndecided": 1}');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('holds the catalog as it is today', () => {
    expect(errorsIn(ROOT)).toBe('');
    const served = mcpTools(fs.readFileSync(path.join(ROOT, TOOLS_SOURCE), 'utf8'));
    expect(served).toContain('pane_capture');
  });

  it('reads a cell as tools, a reason, undecided, or nothing', () => {
    expect(readCell('`a_b` `c`')).toEqual({ tools: ['a_b', 'c'] });
    expect(readCell('no: on screen')).toEqual({ reason: 'on screen' });
    expect(readCell('—')).toEqual({ undecided: true });
    for (const bad of ['', 'no', 'no: ', 'pane_kill', 'later']) expect(readCell(bad)).toBeNull();
  });

  it('passes a tool, a reason, and as many undecided rows as the ratchet', () => {
    catalog(['P1', '`pane_kill`'], ['P2', 'no: on screen'], ['P3', '—']);
    expect(errorsIn(root)).toBe('');
  });

  it('fails one more undecided row, and one fewer until the ratchet follows', () => {
    catalog(['P1', '`pane_kill`'], ['P2', '—'], ['P3', '—']);
    expect(errorsIn(root)).toContain('2 rows leave MCP undecided, over the 1 allowed');
    catalog(['P1', '`pane_kill`']);
    expect(errorsIn(root)).toContain('lower mcpUndecided');
  });

  it('fails a tool with no row, a row with an unknown tool, and an empty cell', () => {
    catalog(['P1', '`pane_gone`'], ['P2', ''], ['P3', '—']);
    const errors = errorsIn(root);
    expect(errors).toContain('names the MCP tool `pane_gone`');
    expect(errors).toContain('FEATURES.md:4 P2: the MCP cell must be');
    expect(errors).toContain('no row in docs/FEATURES*.md: pane_kill');
  });

  it('fails a catalog table without the column', () => {
    write('docs/FEATURES.md', '| Id | Menu | CLI |\n| --- | --- | --- |\n| P1 | — | — |');
    expect(errorsIn(root)).toContain('no MCP column');
  });
});
