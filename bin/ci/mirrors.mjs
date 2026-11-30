import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { codeLines } from './homes.mjs';

/**
 * One fact, one source: where a second copy of a list or a value cannot be
 * generated from the first, bin/ci/mirrors.json names both and this holds
 * them equal. A hand-kept copy drifts in silence: the other side gains a verb,
 * a command or a version, and nothing reads the two together.
 *
 * An entry has two sides, `left` and `right`, each saying where its values
 * are:
 *
 *   file    one file, or `under` a path prefix: every tracked file below it,
 *           tests and stories left out
 *   within  a regex whose first group is the region to read (default: all)
 *   match   a regex run over the region; each match's groups, joined with
 *           `join` (default a space), are one value
 *   split   a regex that cuts each value into several (`a|b`)
 *   map     captured groups renamed before comparing (`{"true": "yes"}`)
 *   only    values this side has and the other need not; one that stops
 *           being true fails, so the list only shrinks
 *
 * `relation` is `equal` (the default) or `subset`: every left value is a right
 * one. A side that finds nothing fails: an extractor the code moved away from
 * would otherwise agree with another one. Comment lines are not read.
 *
 * `node bin/ci/mirrors.mjs --print` shows what every side finds.
 */

const NOT_SOURCE = [
  /(^|\/)__tests__\//,
  /\.test\.[cm]?[jt]sx?$/,
  /\.stories\.tsx?$/,
  /\/stories\//,
];

/** The files a side reads, out of the tracked ones. */
export function sideFiles(side, files) {
  if (side.file) return [side.file];
  return files.filter(
    (file) => file.startsWith(side.under) && !NOT_SOURCE.some((re) => re.test(file)),
  );
}

/** The values a side finds in `files`; throws, naming what was not there. */
export function extract(side, files, read) {
  const values = new Set();
  for (const file of sideFiles(side, files)) {
    let text = codeLines(file, read(file)).join('\n');
    if (side.within) {
      const region = new RegExp(side.within, 'm').exec(text);
      if (!region) throw new Error(`${file} has no region /${side.within}/`);
      text = region[1];
    }
    for (const found of text.matchAll(new RegExp(side.match, 'gm'))) {
      const groups = found.slice(1).map((group) => side.map?.[group] ?? group);
      const whole = groups.join(side.join ?? ' ');
      for (const part of side.split ? whole.split(new RegExp(side.split)) : [whole]) {
        const value = part.trim();
        if (value) values.add(value);
      }
    }
  }
  if (values.size === 0) {
    throw new Error(`${side.file ?? side.under} has nothing matching /${side.match}/`);
  }
  return values;
}

const place = (side) => side.file ?? `${side.under}…`;

/** What is wrong with one entry: a value one side lacks, or a stale `only`. */
export function judge(entry, files, read) {
  const { id, why, left, right, relation = 'equal' } = entry;
  const say = (message) => `[mirrors] ${id} (${why}): ${message}`;
  if (relation !== 'equal' && relation !== 'subset') {
    return [say(`unknown relation "${relation}" in bin/ci/mirrors.json`)];
  }
  let found;
  try {
    found = { left: extract(left, files, read), right: extract(right, files, read) };
  } catch (error) {
    return [say(`${error.message}. Point bin/ci/mirrors.json at where the values are now.`)];
  }
  const errors = [];
  for (const [name, other] of [
    ['left', 'right'],
    ['right', 'left'],
  ]) {
    const side = entry[name];
    const allowed = new Set(side.only ?? []);
    const required = relation === 'equal' || name === 'left';
    if (required) {
      for (const value of found[name]) {
        if (!found[other].has(value) && !allowed.has(value)) {
          errors.push(say(`"${value}" is in ${place(side)} and not in ${place(entry[other])}.`));
        }
      }
    }
    for (const value of allowed) {
      if (!required || !found[name].has(value) || found[other].has(value)) {
        errors.push(
          say(`bin/ci/mirrors.json lists "${value}" in ${name}.only for nothing: drop it.`),
        );
      }
    }
  }
  return errors;
}

function load(root) {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const { mirrors } = JSON.parse(read('bin/ci/mirrors.json'));
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  return { mirrors, files, read };
}

/** The policy check (bin/ci/policy.mjs). */
export function checkMirrors(root, addError) {
  const { mirrors, files, read } = load(root);
  for (const entry of mirrors) {
    for (const error of judge(entry, files, read)) addError(error);
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname && process.argv.includes('--print')) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const { mirrors, files, read } = load(root);
  for (const { id, left, right } of mirrors) {
    for (const side of [left, right]) {
      console.log(`${id} ${place(side)}: ${JSON.stringify([...extract(side, files, read)])}`);
    }
  }
}
