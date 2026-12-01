#!/usr/bin/env node
// `npm run new:verb`: a new `tmuxy <noun> <verb>` in the shell CLI, with its
// help line, its test and its catalog row.

import { addFeatureRow, main, mcpCell, oneLine, ScaffoldError, workspace } from './lib.mjs';
import { ARGS_HELPER, cliTest, dispatchCase, NOUNS } from './verb-templates.mjs';

const DISPATCH = 'packages/tmuxy-cli/bin/tmuxy-cli';
const CONTRACT = 'packages/tmuxy-cli/bin/tmuxy/_contract';

const USAGE = `Usage: npm run new:verb -- <${Object.keys(NOUNS).join('|')}> <verb> --title "<what it does>" --mcp <tool|"no: reason">`;

export function newVerb(root, [noun, verb, ...extra], flags) {
  const spec = Object.hasOwn(NOUNS, noun ?? '') ? NOUNS[noun] : null;
  if (!spec) throw new ScaffoldError(`the noun is one of: ${Object.keys(NOUNS).join(', ')}`);
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(verb ?? '') || extra.length)
    throw new ScaffoldError('one verb, in lowercase words joined by -');
  const title = oneLine('--title', flags.title);
  const files = workspace(root);
  const mcp = mcpCell(files, flags.mcp);

  const script = files.read(spec.script);
  const start = script.indexOf(`\ncmd_${noun}() {`);
  if (start < 0) throw new ScaffoldError(`${spec.script}: no cmd_${noun}()`);
  const body = script.slice(start, script.indexOf('\n}\n', start));
  const taken = [...body.matchAll(/^ {4}([a-z][a-z|-]*)\)/gm)].flatMap((m) => m[1].split('|'));
  const test = `tests/cli/cli-${noun}-${verb}.test.js`;
  if (taken.includes(verb) || files.exists(test))
    throw new ScaffoldError(`tmuxy ${noun} ${verb} (or ${test}) already exists`);
  files.insertBefore(spec.script, /^ {4}--help\|-h/m, dispatchCase(noun, verb), start);

  // The blank line that ends the noun's `Commands:` list.
  const help = files.read(DISPATCH).indexOf(`\nusage_${noun}() {`);
  if (help < 0) throw new ScaffoldError(`${DISPATCH}: no usage_${noun}()`);
  const list = files.read(DISPATCH).indexOf('\nCommands:\n', help);
  const line = `  ${verb.padEnd(13)} ${title} [-t <target>] <value>\n`;
  files.insertBefore(DISPATCH, /^(\n|EOF$)/m, line, list + '\nCommands:\n'.length);

  for (const [name, source] of [
    ['_verb_args', ARGS_HELPER],
    [`_live_${noun}_t`, spec.live],
  ]) {
    const contract = files.read(CONTRACT);
    if (!contract.includes(`\n${name}() {`)) files.write(CONTRACT, contract + source);
  }

  files.write(test, cliTest(noun, verb));
  const id = addFeatureRow(files, spec.doc, spec.prefix, {
    Feature: title,
    CLI: `\`tmuxy ${noun} ${verb}\``,
    MCP: mcp,
    'Enforced by': `\`${test} › tmuxy ${noun} ${verb}\``,
  });

  return {
    written: files.commit(),
    steps: [
      `${spec.script}: replace the \`set-option … @scaffold-${verb}\` line with the verb's tmux command, then the test to match.`,
      `${test}: \`git add\` it, and run \`npm run test:cli\`.`,
      'Regenerate the CLI reference: `npm run gen:cli-doc`.',
      `${spec.doc} ${id}: fill the Mouse / UI, Menu and Keybinding cells it reaches.`,
      'If the UI runs it too, add its `TmuxOp` in packages/tmuxy-ui/src/domain/commands.ts.',
      ...(mcp.startsWith('no:')
        ? []
        : ['Check the MCP tool does the same as the verb (docs/MCP.md).']),
    ],
  };
}

main(import.meta.url, {
  usage: USAGE,
  options: { title: { type: 'string' }, mcp: { type: 'string' } },
  scaffold: newVerb,
});
