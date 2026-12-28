#!/usr/bin/env node
/**
 * The plugin API only grows (docs/PLUGIN-API.md): removing or changing any of
 * it needs `api = 2`. This reads the surface from the code that implements it
 * and from the tables of the docs that promise it (docs/PLUGIN-API.md and the
 * `PLUGIN-API-*.md` pages it links), one line per entry, and holds it to the
 * checked-in bin/ci/plugin-api.snapshot.json:
 *
 *   - an entry of the snapshot that is gone (removed, or changed, which reads
 *     as one gone and one new) fails while the API version is the snapshot's;
 *   - a new manifest key a plugin would have to add fails the same way;
 *   - any other new entry fails until the snapshot records it
 *     (`node bin/ci/plugin-api.mjs --update`, which refuses the two above).
 */
import fs from 'node:fs';
import path from 'node:path';

export const SNAPSHOT = 'bin/ci/plugin-api.snapshot.json';
const CORE = 'packages/tmuxy-core/src';
const PLUGINS = `${CORE}/plugins`;
const DOC = 'docs/PLUGIN-API.md';
const CLI_PANE = 'packages/tmuxy-cli/bin/tmuxy/cli-pane.sh';

const MANIFEST = [
  'manifest.rs',
  'manifest/guards.rs',
  'manifest/actions.rs',
  'manifest/layouts.rs',
  'manifest/tab_rules.rs',
  'manifest/methods.rs',
  'manifest/validate.rs',
  'manifest/ui.rs',
];
/** The structs a plugin reads, as JSON: file → name. */
const OUTPUTS = {
  'links.rs': ['LinkInfo'],
  'guards.rs': ['ClosingPane', 'Objection'],
  'inventory.rs': ['Plugin', 'Action', 'Layout'],
};
/** The enums whose lowercase variant names a manifest or a context spells. */
const SERDE_ENUMS = { 'manifest.rs': ['Platform', 'Menu', 'Surface'] };
/** The enums whose words are their `as_str` arms. */
const WORD_ENUMS = {
  'invoke/token.rs': ['Trigger'],
  'manifest/guards.rs': ['GuardEvent'],
  'manifest/sections.rs': ['KeyTable'],
};

/** The body of the first brace block after `head` in `text`, or null. */
function blockAfter(text, head) {
  const found = head.exec(text);
  if (!found) return null;
  const open = text.indexOf('{', found.index);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  return null;
}

function need(value, what) {
  if (value === null || value.length === 0) {
    throw new Error(`${what} was not found: teach bin/ci/plugin-api.mjs where it is now`);
  }
  return value;
}

/** `{name, type, optional}` for each field of a struct's body, as serde names it. */
export function structFields(body) {
  const fields = [];
  let attrs = '';
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    const field = line.match(/^(?:pub(?:\([^)]*\))?\s+)?(\w+):\s*(.+?),?$/);
    if (!field || line.startsWith('#') || attrs.split('[').length > attrs.split(']').length) {
      attrs += line;
      continue;
    }
    const [, ident, declared] = field;
    if (!/\bskip\b/.test(attrs)) {
      const type = declared
        .replace(/\b[a-z_]+::/g, '')
        .replace(/Spanned<((?:[^<>]|<[^<>]*>)*)>/g, '$1');
      fields.push({
        name: attrs.match(/\brename = "([^"]+)"/)?.[1] ?? ident,
        type,
        optional: /\bdefault\b|skip_serializing_if/.test(attrs) || type.startsWith('Option<'),
      });
    }
    attrs = '';
  }
  return fields;
}

function structEntries(kind, name, text) {
  const body = need(
    blockAfter(text, new RegExp(`\\bstruct ${name}\\b[^;{(]*\\{`)),
    `struct ${name}`,
  );
  const label = name.replace(/^Raw/, '').toLowerCase();
  return structFields(body).map(
    (f) => `${kind} ${label}.${f.name}: ${f.type}${f.optional ? ' (optional)' : ''}`,
  );
}

/** The API doc, then each companion it links (`PLUGIN-API-<NAME>.md`), once each, as repo paths. */
export function apiDocs(read) {
  const links = read(DOC).matchAll(/\]\((PLUGIN-API-[\w-]+\.md)(?:#[^)]*)?\)/g);
  return [DOC, ...new Set([...links].map((m) => `docs/${m[1]}`))];
}

/** The `docs/PLUGIN-API-*.md` files of `names` that the API doc does not link. */
export function orphanDocs(names, linked) {
  return names.filter((n) => /^PLUGIN-API-[\w-]+\.md$/.test(n) && !linked.includes(`docs/${n}`));
}

/** The backticked words of a doc's tables (first column) and option and exit-code prose. */
export function docEntries(doc) {
  const entries = [];
  let section = '';
  for (const line of doc.split('\n')) {
    const heading = line.match(/^#{2,3} (.+)$/);
    if (heading) section = heading[1].replace(/`/g, '');
    const cell = line.match(/^\|((?:\\\||[^|])+)\|/)?.[1];
    for (const [, word] of cell?.matchAll(/`([^`]+)`/g) ?? []) {
      entries.push(`doc ${section}: ${word.replace(/\\\|/g, '|')}`);
    }
    if (section === 'The tmux options') {
      for (const [, word] of line.matchAll(/`(@tmuxy-[\w*-]+)`/g)) {
        entries.push(`doc ${section}: ${word}`);
      }
    }
  }
  const codes = doc.match(/Exit codes, for every verb:([\s\S]*?);\s*`--wait`/)?.[1] ?? '';
  for (const [, code, meaning] of codes.matchAll(/`(\d+)`\s+([^,`]+)/g)) {
    entries.push(`doc exit code ${code}: ${meaning.replace(/\s+/g, ' ').trim()}`);
  }
  return entries;
}

/** The whole surface as it is now: `{api, entries}`. */
export function surface(read) {
  const plugin = (file) => read(`${PLUGINS}/${file}`);
  const entries = [];

  for (const file of MANIFEST) {
    const text = plugin(file);
    for (const [, name] of text.matchAll(/\bstruct (Raw\w+)\s*\{/g)) {
      entries.push(...structEntries('manifest', name, text));
    }
  }
  for (const [file, names] of Object.entries(OUTPUTS)) {
    for (const name of names) entries.push(...structEntries('json', name, plugin(file)));
  }
  for (const [file, names] of Object.entries(SERDE_ENUMS)) {
    for (const name of names) {
      const body = need(blockAfter(plugin(file), new RegExp(`\\benum ${name}\\s*\\{`)), name);
      for (const [, variant] of body.matchAll(/^\s*([A-Z]\w*)\s*,/gm)) {
        entries.push(`value ${name}: ${variant.toLowerCase()}`);
      }
    }
  }
  for (const [file, names] of Object.entries(WORD_ENUMS)) {
    for (const name of names) {
      const impl = need(blockAfter(plugin(file), new RegExp(`\\bimpl ${name}\\s*\\{`)), name);
      const arms = need(blockAfter(impl, /fn as_str\b/), `${name}::as_str`);
      for (const [, word] of arms.matchAll(/=>\s*"([^"]+)"/g)) {
        entries.push(`value ${name}: ${word}`);
      }
    }
  }

  // The words a manifest's `match` and a setting's `type` take.
  const validate = plugin('manifest/validate.rs');
  const links = need(blockAfter(validate, /match l\.kind\b[^{]*\{/), 'the link kinds');
  for (const [, word] of links.matchAll(/^ {12}"(\w+)" =>/gm)) entries.push(`value match: ${word}`);
  const types = need(blockAfter(validate, /match \(s\.kind\b[^{]*\{/), 'the setting types');
  for (const [, word] of types.matchAll(/^\s*\("(\w+)",/gm)) entries.push(`value type: ${word}`);

  const invoke = plugin('invoke.rs');
  const guards = plugin('guards.rs');
  const methods = plugin('methods.rs');
  const env = new Set(
    [
      ...`${invoke}\n${guards}\n${methods}`.matchAll(
        /(?:\.env\(\s*"(TMUX[A-Z_]*)"|"(TMUX[A-Z_]*)"\.into\(\))/g,
      ),
    ].map((m) => m[1] ?? m[2]),
  );
  for (const name of need([...env], 'the plugin environment')) entries.push(`env ${name}`);

  const context = need(blockAfter(invoke, /serde_json::json!\(\{/), 'the context JSON');
  for (const [, key, value] of context.matchAll(/^\s*"(\w+)":\s*(\{[^}]*\})?/gm)) {
    entries.push(`context ${key}`);
    for (const [, inner] of value?.matchAll(/"(\w+)":/g) ?? []) {
      entries.push(`context ${key}.${inner}`);
    }
  }
  for (const [, key] of `${invoke}\n${guards}\n${methods}`.matchAll(/context\["(\w+)"\]\s*=/g)) {
    entries.push(`context ${key}`);
  }

  const list = need(
    read(CLI_PANE)
      .split('\n')
      .find((l) => l.includes('printf "{\\"id\\"')) ?? null,
    "`pane list --json`'s printf",
  );
  const row = list.slice(list.indexOf('printf "{\\"id\\"'));
  for (const [, key] of row.slice(0, row.indexOf('}",')).matchAll(/\\"(\w+)\\":/g)) {
    entries.push(`json pane list: ${key}`);
  }

  const docs = apiDocs(read);
  entries.push(
    ...need(
      docs.flatMap((doc) => docEntries(read(doc))),
      `the tables of ${docs.join(', ')}`,
    ),
  );

  const version = read(`${CORE}/plugins.rs`).match(/API_VERSION: u32 = (\d+);/)?.[1];
  return {
    api: Number(need(version ?? null, 'API_VERSION')),
    entries: [...new Set(entries)].sort(),
  };
}

const optionals = /\s*\[(?:[^[\]]|\[[^[\]]*\])*\]/g;

/** Whether the CLI row `now` is `old` with only new `[…]` arguments. */
export function grows(old, now) {
  if (!old.startsWith('doc The CLI: ')) return false;
  const kept = old.match(optionals) ?? [];
  return (
    old.replace(optionals, '') === now.replace(optionals, '') &&
    kept.every((part) => now.includes(part.trim()))
  );
}

/** What `now` does to `before` that its API version does not allow, and what is new. */
export function compare(before, now) {
  const have = new Set(now.entries);
  const had = new Set(before.entries);
  const added = now.entries.filter((e) => !had.has(e));
  const removed = before.entries.filter((e) => !have.has(e));
  const lost = removed.filter((e) => !added.some((a) => grows(e, a)));
  // A required key in a section manifests already write breaks every one of
  // them; a section of its own is nobody's yet.
  const section = (e) => e.slice(0, e.indexOf('.') + 1);
  const sections = new Set(before.entries.filter((e) => e.startsWith('manifest ')).map(section));
  const demanded = added.filter(
    (e) => e.startsWith('manifest ') && !e.endsWith('(optional)') && sections.has(section(e)),
  );
  const bumped = now.api > before.api;
  const breaking = bumped ? [] : [...lost.map((e) => `- ${e}`), ...demanded.map((e) => `+ ${e}`)];
  return { breaking, added, removed, bumped };
}

const reader = (root) => (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

export function checkPluginApi(root, addError) {
  const read = reader(root);
  const linked = apiDocs(read);
  for (const name of orphanDocs(fs.readdirSync(path.join(root, 'docs')), linked)) {
    addError(`[plugin-api] docs/${name} is not linked from ${DOC}, so nothing holds its tables`);
  }
  let now;
  try {
    now = surface(read);
  } catch (e) {
    addError(`[plugin-api] ${e.message}`);
    return;
  }
  const before = JSON.parse(read(SNAPSHOT));
  const { breaking, added, removed, bumped } = compare(before, now);
  if (breaking.length) {
    addError(
      `[plugin-api] api = ${now.api} only grows (${DOC}), and this removes, changes or newly requires:\n  ${breaking.join('\n  ')}\n  Keep it, or ship the change as api = ${before.api + 1}.`,
    );
  } else if (added.length || removed.length || bumped || now.api !== before.api) {
    const list = [...removed.map((e) => `- ${e}`), ...added.map((e) => `+ ${e}`)];
    addError(
      `[plugin-api] ${SNAPSHOT} is behind the plugin API:\n  ${list.join('\n  ') || `api = ${now.api}`}\n  Run \`node bin/ci/plugin-api.mjs --update\` and commit it.`,
    );
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const file = path.join(root, SNAPSHOT);
  if (process.argv.includes('--update')) {
    const now = surface(reader(root));
    const breaking = fs.existsSync(file)
      ? compare(JSON.parse(fs.readFileSync(file, 'utf8')), now).breaking
      : [];
    if (breaking.length) {
      console.error(
        `plugin-api: not recorded, api = ${now.api} only grows:\n${breaking.join('\n')}`,
      );
      process.exit(1);
    }
    fs.writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
  }
  const errors = [];
  checkPluginApi(root, (e) => errors.push(e));
  for (const error of errors) console.error(error);
  process.exit(errors.length ? 1 : 0);
}
