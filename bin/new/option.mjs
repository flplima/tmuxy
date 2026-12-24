#!/usr/bin/env node
// `npm run new:option`: a new `@tmuxy-*` user option, with its constant, its
// shipped default, its test and its row in the configuration docs and the catalog.

import { addFeatureRow, main, mcpCell, oneLine, ScaffoldError, workspace } from './lib.mjs';
import { neededVersion } from '../ci/unreleased-notes.mjs';
import { optionTest, optionTestTitle } from './option-test.mjs';

const CONSTANTS = 'packages/tmuxy-core/src/constants/tmux_options.rs';
const DEFAULTS = 'packages/tmuxy-core/assets/tmuxy.defaults.conf';
const DOC = 'docs/wiki/Configuration.md';
const FEATURES = 'docs/FEATURES-APP.md';

const USAGE =
  'Usage: npm run new:option -- <name> --default <value> --title "<what it does>" [--mcp "no: reason"]';

export function newOption(root, [raw, ...extra], flags) {
  const name = (raw ?? '').replace(/^@tmuxy-/, '');
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || extra.length)
    throw new ScaffoldError('one option name, in lowercase words joined by -');
  // Written bare into tmux.conf, so nothing tmux would read as more than a word.
  const value = flags.default ?? '';
  if (!/^[A-Za-z0-9._,+-]+$/.test(value))
    throw new ScaffoldError('--default is required: one word (on, off, 3, smallest)');
  const title = oneLine('--title', flags.title).replace(/\.$/, '');
  const files = workspace(root);
  const option = `@tmuxy-${name}`;
  const constant = name.replaceAll('-', '_').toUpperCase();
  const constants = files.read(CONSTANTS);
  if (constants.includes(`"${option}"`) || new RegExp(`const ${constant}:`).test(constants))
    throw new ScaffoldError(`${option} (or ${constant}) already exists`);
  const test = `tests/cli/cli-option-${name}.test.js`;
  if (files.exists(test)) throw new ScaffoldError(`${test} already exists`);
  const { version } = JSON.parse(files.read('package.json'));
  const mcp = mcpCell(files, flags.mcp ?? "no: the person's settings");

  files.write(
    CONSTANTS,
    `${constants}\n/// ${title} (\`${option}\`).\npub const ${constant}: &str = "${option}";\n`,
  );
  // The user options end where the terminal's own settings begin.
  files.insertBefore(
    DEFAULTS,
    /^# =+\n# Terminal Settings$/m,
    `# ${title}.\nset -g ${option} ${value}\n\n`,
  );
  files.insertBefore(
    DOC,
    /^\| `@tmuxy-css-<variable>`/m,
    `| \`${option}\` | \`${value}\` | ${title}. _${neededVersion(version)}_ |\n`,
  );
  files.write(test, optionTest(option, value, { defaults: DEFAULTS, doc: DOC }));
  const id = addFeatureRow(files, FEATURES, 'K', {
    Feature: title,
    MCP: mcp,
    'Config / Tag': `\`${option}\``,
    'Enforced by': `\`${test} › ${optionTestTitle(option)}\``,
  });

  return {
    written: files.commit(),
    steps: [
      `Read ${constant} where it takes effect (an appearance switch goes through packages/tmuxy-core/src/theme.rs).`,
      `If the UI or the CLI scripts name it, list it in packages/tmuxy-core/tests/generated_constants.rs and run \`UPDATE_GENERATED=1 cargo test -p tmuxy-core --test generated_constants\`.`,
      `${FEATURES} ${id}: add the menu item, if any.`,
      `${test}: \`git add\` it; once the option does something, cite the test of that in ${id}.`,
      `${DEFAULTS} and ${DOC}: say what each value does.`,
      'Test it, and run `cargo test --workspace`.',
    ],
  };
}

main(import.meta.url, {
  usage: USAGE,
  options: { default: { type: 'string' }, title: { type: 'string' }, mcp: { type: 'string' } },
  scaffold: newOption,
});
