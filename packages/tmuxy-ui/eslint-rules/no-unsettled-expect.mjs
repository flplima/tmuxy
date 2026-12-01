/**
 * An E2E assertion on one reading of something that changes on its own time:
 * `expect(await read())` looks once, so it passes where the machine is fast
 * enough and fails where it is not. The reading is waited for instead
 * (`waitUntil`, `settled`: tests/helpers/wait.js), and only a call that does
 * that waiting itself may be asserted on directly: one named `waitFor…`,
 * `waitUntil…` or `settled`, or one listed in the `settled` option.
 *
 * The sites that predate the rule are counted per file in `ceilings`
 * (`unsettledExpects` in bin/ci/ratchets.json). A file over its ceiling
 * reports every site; one under it is told to lower the number, so a count
 * only goes down.
 */
const WAITING_NAME = /^(waitFor|waitUntil|settled)/;

/** The `await` an asserted expression reads from: `await x()`, `(await x()).length`, `!await x()`. */
function awaitedIn(node) {
  let current = node;
  while (current) {
    if (current.type === 'AwaitExpression') return current;
    if (current.type === 'MemberExpression') current = current.object;
    else if (current.type === 'ChainExpression') current = current.expression;
    else if (current.type === 'UnaryExpression') current = current.argument;
    else if (current.type === 'CallExpression') current = current.callee;
    else return null;
  }
  return null;
}

/** The name a call goes by: `read()` and `page.read()` are both `read`. */
function calledName(call) {
  const callee = call.callee;
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression') return callee.property.name ?? '';
  return '';
}

export default {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          settled: { type: 'array', items: { type: 'string' } },
          ceilings: { type: 'object', additionalProperties: { type: 'integer', minimum: 1 } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      unsettled:
        '`expect(await {{name}}())` reads once. Wait for what is expected (`waitUntil`) or ' +
        'for the reading to hold still (`settled`), both in tests/helpers/wait.js.{{over}}',
      lower:
        '{{count}} one-read assertions here, under the {{ceiling}} allowed: set ' +
        'unsettledExpects["{{file}}"] in bin/ci/ratchets.json to {{count}} (remove the entry at 0).',
    },
  },
  create(context) {
    const { settled = [], ceilings = {} } = context.options[0] ?? {};
    const file = context.filename.slice(context.cwd.length + 1).replaceAll('\\', '/');
    const ceiling = ceilings[file] ?? 0;
    const found = [];

    return {
      "CallExpression[callee.name='expect']"(node) {
        const awaited = awaitedIn(node.arguments[0]);
        // A promise held in a variable is a single answer, not a reading.
        if (awaited?.argument.type !== 'CallExpression') return;
        const name = calledName(awaited.argument);
        if (WAITING_NAME.test(name) || settled.includes(name)) return;
        found.push({ node, name });
      },
      'Program:exit'(program) {
        if (found.length > ceiling) {
          const over = ceiling
            ? ` (${found.length} in this file, over the ${ceiling} that bin/ci/ratchets.json allows)`
            : '';
          for (const { node, name } of found) {
            context.report({ node, messageId: 'unsettled', data: { name, over } });
          }
        } else if (found.length < ceiling) {
          context.report({
            node: program,
            messageId: 'lower',
            data: { count: found.length, ceiling, file },
          });
        }
      },
    };
  },
};
