import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  apiDocs,
  checkPluginApi,
  compare,
  docEntries,
  orphanDocs,
  structFields,
  surface,
} from './plugin-api.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

/** The surface with one file edited. */
function edited(file, from, to) {
  expect(read(file)).toContain(from);
  return surface((rel) => (rel === file ? read(rel).replace(from, to) : read(rel)));
}

describe('the plugin API snapshot', () => {
  const now = surface(read);

  it('records the surface as it is today', () => {
    const errors = [];
    checkPluginApi(ROOT, (e) => errors.push(e));
    expect(errors).toEqual([]);
  });

  it('fails a variable, a context field or a manifest key that is renamed', () => {
    const invoke = 'packages/tmuxy-core/src/plugins/invoke.rs';
    for (const [from, to, gone] of [
      ['"TMUXY_TARGET_PANE".into()', '"TMUXY_PANE".into()', '- env TMUXY_TARGET_PANE'],
      ['"session": info.session', '"sess": info.session', '- context session'],
    ]) {
      expect(compare(now, edited(invoke, from, to)).breaking).toContain(gone);
    }
    const guards = 'packages/tmuxy-core/src/plugins/manifest/guards.rs';
    expect(
      compare(now, edited(guards, 'on: Spanned<String>', 'when: Spanned<String>')).breaking,
    ).toEqual(['- manifest guard.on: String', '+ manifest guard.when: String']);
  });

  it('lets the same change through under a new api version', () => {
    const next = { api: now.api + 1, entries: now.entries.slice(1) };
    expect(compare(now, next).breaking).toEqual([]);
  });

  it('takes an addition, a new [argument] included, but not a newly required key', () => {
    const doc = 'docs/PLUGIN-API.md';
    const grown = edited(doc, '`tmuxy tab create [--json]`', '`tmuxy tab create [--json] [-d]`');
    expect(compare(now, grown).breaking).toEqual([]);
    const less = edited(doc, '`tmuxy tab create [--json]`', '`tmuxy tab create`');
    expect(compare(now, less).breaking).toEqual(['- doc The CLI: tmuxy tab create [--json]']);
    const added = { api: now.api, entries: [...now.entries, 'manifest guard.why: String'] };
    expect(compare(now, added).breaking).toEqual(['+ manifest guard.why: String']);
  });

  it('reads a struct field as serde names it', () => {
    const body = `
      #[serde(rename = "match")]
      kind: Spanned<String>,
      #[serde(
          default,
          rename = "ref"
      )]
      pub(super) git_ref: Option<String>,
      #[serde(skip)]
      pub hidden: bool,`;
    expect(structFields(body)).toEqual([
      { name: 'match', type: 'String', optional: false },
      { name: 'ref', type: 'Option<String>', optional: true },
    ]);
  });

  it('reads the exit codes and the first column of the doc tables', () => {
    const doc = [
      '## The CLI',
      '| `tmuxy a <x\\|y>` | `not this` |',
      'Exit codes, for every verb: `0` ok, `2` bad command',
      'line; `--wait` exits',
    ].join('\n');
    expect(docEntries(doc)).toEqual([
      'doc The CLI: tmuxy a <x|y>',
      'doc exit code 0: ok',
      'doc exit code 2: bad command line',
    ]);
  });

  it('still reads the pages that moved out of the API doc', () => {
    expect(now.entries).toContain('doc Preview pages: tmuxy.emit(value)');
    expect(now.entries.filter((e) => e.startsWith('doc Themes: ')).length).toBeGreaterThan(0);
  });

  describe('a row that moves between the API doc and its companions', () => {
    const pages = 'docs/PLUGIN-API-PAGES.md';
    const row = read(pages)
      .split('\n')
      .find((l) => l.startsWith('| `tmuxy.emit(value)`'));
    const withPages = (edit) =>
      surface((rel) => {
        if (rel === pages) return read(rel).replace(`${row}\n`, '');
        return edit(rel);
      });

    it('may move', () => {
      const moved = withPages((rel) =>
        rel === 'docs/PLUGIN-API.md'
          ? `${read(rel)}\n## Preview pages\n\n| In the page | What it does |\n| --- | --- |\n${row}\n`
          : read(rel),
      );
      const { breaking, added, removed } = compare(now, moved);
      expect({ breaking, added, removed }).toEqual({ breaking: [], added: [], removed: [] });
    });

    it('may not go', () => {
      expect(compare(now, withPages(read)).breaking).toEqual([
        '- doc Preview pages: tmuxy.emit(value)',
      ]);
    });
  });

  it('finds the companions the API doc links, once each', () => {
    const docs = {
      'docs/PLUGIN-API.md': [
        '[a](PLUGIN-API-PAGES.md#preview-pages) and [b](PLUGIN-API-THEMES.md)',
        'again [c](PLUGIN-API-PAGES.md), and [d](PLUGINS-PAGES.md) and [e](PLUGINS.md#x)',
      ].join('\n'),
    };
    expect(apiDocs((rel) => docs[rel])).toEqual([
      'docs/PLUGIN-API.md',
      'docs/PLUGIN-API-PAGES.md',
      'docs/PLUGIN-API-THEMES.md',
    ]);
  });

  it('names a PLUGIN-API-*.md the API doc does not link, and nothing else', () => {
    const linked = ['docs/PLUGIN-API.md', 'docs/PLUGIN-API-PAGES.md'];
    const names = [
      'PLUGIN-API.md',
      'PLUGIN-API-PAGES.md',
      'PLUGIN-API-X.md',
      'PLUGINS.md',
      'README.md',
    ];
    expect(orphanDocs(names, linked)).toEqual(['PLUGIN-API-X.md']);
  });
});
