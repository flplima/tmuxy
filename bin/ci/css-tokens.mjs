import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Every custom property the UI reads has to be one something sets. A
 * `var()` naming a property nothing declares fails silently: with a fallback
 * the fallback always wins, whatever the theme says, and without one the
 * whole declaration is dropped.
 *
 * Three rules over the UI's styles, scripts and themes:
 *
 * 1. A property read is declared: by styles.css, a theme, a component's
 *    stylesheet, or a script (`setProperty`, a style object, a CSS template).
 *    One declared only by a story or a test counts only for stories and tests.
 * 2. A token (declared by styles.css or a theme) takes no literal fallback: it
 *    is always set, so the literal is dead, or hides a misspelt name. Another
 *    `var()` as the fallback is allowed, and is held to the same rules.
 * 3. A token styles.css lacks is declared by every theme face, unless the file
 *    reading it declares it itself (a theme's private palette).
 */

const UI = 'packages/tmuxy-ui/';
export const BASE_SHEET = `${UI}src/styles.css`;
const THEMES = `${UI}public/themes/`;
const FACES = ['dark', 'light'];

const isTest = (file) => /\/(__tests__|stories|test)\/|\.(stories|test)\.tsx?$/.test(file);
const isScript = (file) => /\.[cm]?tsx?$/.test(file);

/** Comments blanked, line numbers kept. */
function withoutComments(file, text) {
  const blank = (span) => span.replace(/[^\n]/g, ' ');
  const out = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  return isScript(file) ? out.replace(/^\s*\/\/.*$/gm, blank) : out;
}

const SHEET_DECLARATIONS = [/(?<![\w-])(--[\w-]+)\s*:/g, /@property\s+(--[\w-]+)/g];

const SCRIPT_DECLARATIONS = [
  // A style object's key: `'--x': v`, `['--x' as string]: v`.
  /['"](--[\w-]+)['"](?:\s+as\s+[\w.]+)?\s*\]?\s*:/g,
  /setProperty\(\s*['"](--[\w-]+)['"]/g,
  // A name kept in a constant, to be handed to setProperty.
  /\bconst\s+\w+\s*=\s*['"](--[\w-]+)['"]/g,
  // A line of a stylesheet written as a template.
  /^\s*(--[\w-]+)\s*:/gm,
];

export function declarations(file, text) {
  const code = withoutComments(file, text);
  const patterns = isScript(file) ? SCRIPT_DECLARATIONS : SHEET_DECLARATIONS;
  return new Set(patterns.flatMap((re) => [...code.matchAll(re)].map((m) => m[1])));
}

/** `var(--x)` reads: the name, whether it is built (`--x-${n}`), the fallback's kind. */
export function reads(file, text) {
  const code = withoutComments(file, text);
  const re = /var\(\s*(--[\w-]*)(\$\{)?(\s*,\s*(var\()?)?/g;
  return [...code.matchAll(re)].map((m) => ({
    name: m[1],
    built: Boolean(m[2]),
    literalFallback: Boolean(m[3]) && !m[4],
    line: code.slice(0, m.index).split('\n').length,
  }));
}

/** The tokens each face of a theme declares: `{ 'x.css (dark)': Set }`. */
function themeFaces(file, text) {
  const code = withoutComments(file, text);
  return FACES.map((face) => {
    const blocks = code.matchAll(new RegExp(`:root\\.theme-${face}\\s*\\{([^}]*)\\}`, 'g'));
    const body = [...blocks].map((m) => m[1]).join('\n');
    return [`${path.basename(file)} (${face})`, declarations(file, body)];
  });
}

function index(files) {
  const declaredIn = new Map();
  const faces = [];
  for (const [file, text] of Object.entries(files)) {
    if (file.startsWith(THEMES)) faces.push(...themeFaces(file, text));
    for (const name of declarations(file, text)) {
      if (!declaredIn.has(name)) declaredIn.set(name, new Set());
      declaredIn.get(name).add(file);
    }
  }
  return { declaredIn, faces };
}

/** What is wrong with one read of one property in `file`, or null. */
function fault(file, read, { declaredIn, faces }) {
  const { name } = read;
  if (read.built) {
    const known = [...declaredIn.keys()].some((declared) => declared.startsWith(name));
    return known ? null : `builds a name on ${name}, and nothing declares one that starts so`;
  }
  const sites = [...(declaredIn.get(name) ?? [])].filter((s) => isTest(file) || !isTest(s));
  if (sites.length === 0) {
    return `reads ${name}, which nothing declares: its fallback always wins, or the declaration is dropped`;
  }
  const inBase = sites.includes(BASE_SHEET);
  const inTheme = sites.some((site) => site.startsWith(THEMES));
  if ((inBase || inTheme) && read.literalFallback) {
    return `gives the token ${name} a literal fallback: it is always set, so drop the fallback`;
  }
  if (inBase || !inTheme || sites.includes(file)) return null;
  const missing = faces.filter(([, names]) => !names.has(name)).map(([face]) => face);
  return missing.length === 0
    ? null
    : `reads ${name}, which styles.css lacks and so does ${missing.join(', ')}`;
}

/** Every fault in `files` (repo-relative path → text), as messages. */
export function tokenErrors(files) {
  const known = index(files);
  return Object.entries(files).flatMap(([file, text]) =>
    reads(file, text).flatMap((read) => {
      const what = fault(file, read, known);
      return what ? [`[css-tokens] ${file}:${read.line} ${what}.`] : [];
    }),
  );
}

function uiFiles(root) {
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', `${UI}src`, THEMES, UI],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  ).split('\0');
  const wanted = new RegExp(`^${UI}(src/.*\\.(css|tsx?)|public/themes/.*\\.css|[^/]+\\.html)$`);
  return Object.fromEntries(
    listed
      .filter((file) => wanted.test(file) && fs.existsSync(path.join(root, file)))
      .map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]),
  );
}

/** The policy check (bin/ci/policy.mjs). */
export function checkCssTokens(root, addError) {
  for (const error of tokenErrors(uiFiles(root))) addError(error);
}
