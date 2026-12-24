// The updates page's entries: updates/<version>.md, one per release. The
// front matter has `title`, `date` (the day it was promoted) and `summary`
// (one plain sentence); the body is markdown.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SITE = 'https://tmuxy.sh';

const FIELDS = ['title', 'date', 'summary'];

const isDay = (text) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));

/** The release a file name stands for. It ends up in links, so it is put
 *  together again from its three numbers. */
function parseVersion(name) {
  const match = name.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) throw new Error(`updates/${name}.md: the name is not a version`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** One entry. Throws on a name or a front matter the page or the feed cannot
 *  use, so a typo fails the build instead of publishing a blank title. */
export function parseUpdate(name, source) {
  const [major, minor, patch] = parseVersion(name);
  const version = `${major}.${minor}.${patch}`;
  const match = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`updates/${version}.md: no front matter`);
  const fields = Object.fromEntries(
    match[1].split('\n').map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  );
  for (const field of FIELDS) {
    if (!fields[field]) throw new Error(`updates/${version}.md: no ${field}`);
  }
  if (!isDay(fields.date)) throw new Error(`updates/${version}.md: date is not YYYY-MM-DD`);
  const { title, date, summary } = fields;
  // A dot in a fragment works, but breaks a CSS selector for it.
  const anchor = `v${major}-${minor}-${patch}`;
  return { version, anchor, title, date, summary, body: match[2].trim() };
}

/** Every entry, newest first. */
export function readUpdates(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => parseUpdate(name.slice(0, -'.md'.length), readFileSync(join(dir, name), 'utf8')))
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
}
