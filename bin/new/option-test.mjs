/** The test `option.mjs` writes, and the title the option's catalog row cites. */

export const optionTestTitle = (option) => `ships ${option} with its default, as the docs say`;

export function optionTest(option, value, { defaults, doc }) {
  return `const fs = require('fs');
const path = require('path');

const lines = (file) =>
  fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8').split('\\n');

describe('${option}', () => {
  test('${optionTestTitle(option)}', () => {
    expect(lines('${defaults}')).toContain('set -g ${option} ${value}');
    const row = lines('${doc}').find((line) => line.startsWith('| \`${option}\`'));
    expect(row).toContain('| \`${value}\`');
  });
});
`;
}
