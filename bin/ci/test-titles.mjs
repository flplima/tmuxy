/**
 * The titles of the tests a source file declares: what a doc's `file › title`
 * may name. A word that is merely somewhere in the file (a comment, a helper,
 * a string in an assertion) is not one.
 *
 *   - JavaScript and TypeScript: the title of an `it(`, `test(` or
 *     `describe(` call (`.each(…)(…)`, `.only` and the like included), or the
 *     E2E suites' `describeE2E(`;
 *   - Storybook: the name of an exported story;
 *   - Rust: the name of a function under a `#[test]` (or `#[tokio::test]`).
 */

const STRING = String.raw`(?:'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\x60(?:\\.|[^\x60\\])*\x60)`;
const JOINED = String.raw`${STRING}(?:\s*\+\s*${STRING})*`;
const CALL = new RegExp(
  String.raw`(?<![\w.$])(?:it|test|describe|describeE2E)(?:\.\w+)*\s*\(\s*(${JOINED})`,
  'g',
);
// `it.each(table)('title', …)` and `describe.each\`table\`('title', …)`.
const EACH = new RegExp(
  String.raw`(?<![\w.$])(?:it|test|describe|describeE2E)(?:\.\w+)*\.each\b[\s\S]*?[)\x60]\s*\(\s*(${JOINED})\s*,`,
  'g',
);
const STORY = /^export const ([A-Z]\w*)\b/gm;
const RUST_TEST =
  /#\[(?:\w+::)*test\b[^\]]*\]\s*(?:#\[[^\]]*\]\s*|\/\/[^\n]*\n\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/g;

function unquote(joined) {
  return [...joined.matchAll(new RegExp(STRING, 'g'))]
    .map(([s]) => s.slice(1, -1).replace(/\\(.)/g, '$1'))
    .join('');
}

/** Every test title `file` declares, given its text. */
export function testTitles(file, text) {
  if (file.endsWith('.rs')) return [...text.matchAll(RUST_TEST)].map((m) => m[1]);
  // A test commented out is not one: drop whole-line and block comments.
  const code = text.replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '');
  const titles = [CALL, EACH].flatMap((re) => [...code.matchAll(re)].map((m) => unquote(m[1])));
  if (/\.stories\.tsx?$/.test(file)) titles.push(...[...code.matchAll(STORY)].map((m) => m[1]));
  return titles;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether a cited title names `title`. `…` in the citation stands for any
 * text, as does a `${…}` or `%s` the test fills in at run time. A test's tier
 * tag (`[nightly]`, `[v86]`) at its end may be left out.
 */
export function titleMatches(cited, title) {
  const trim = (t) => t.trim().replace(/\.$/, '');
  const untagged = title.replace(/\s*\[(?:nightly|v86)\]$/, '');
  if (untagged !== title && titleMatches(cited, untagged)) return true;
  if (trim(cited) === trim(title)) return true;
  const pattern = trim(cited)
    .split('…')
    .map((piece) => escape(piece.trim()))
    .join('.*');
  if (cited.includes('…') && new RegExp(`^${pattern}\\.?$`).test(title)) return true;
  const holes = /\$\{[^}]*\}|%[sdifjop#%]|\$[a-z]\w*/;
  if (!holes.test(title)) return false;
  const filled = title.split(new RegExp(holes, 'g')).map(escape).join('.*');
  return new RegExp(`^${filled}$`).test(trim(cited));
}
