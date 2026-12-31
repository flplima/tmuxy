import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const read = (path) => readFileSync(resolve(APP, path), 'utf8');

describe('the site’s content security policy', () => {
  it('lets the plugins page fetch the index it lists', () => {
    const index = /INDEX_URL = '([^']+)'/.exec(read('plugins/page.tsx'))[1];
    const connect = /"connect-src ([^"]+)"/.exec(read('layout.tsx'))[1].split(' ');
    expect(connect).toContain(new URL(index).origin);
  });
});
