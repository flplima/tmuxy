import { describe, expect, it } from 'vitest';
import { extract, judge, sideFiles } from './mirrors.mjs';

const files = {
  'cli.sh': 'run() {\n  # gone)\n  kill)\n  next|prev)\n}\n',
  'help.txt': '  kill\n  next\n  prev\n',
};
const tracked = Object.keys(files);
const read = (file) => files[file];
const entry = () => ({
  id: 'verbs',
  why: 'help lists every verb',
  left: {
    file: 'cli.sh',
    within: '^run\\(\\) \\{([\\s\\S]*?)^\\}',
    match: '^ {2}(.+)\\)$',
    split: '\\|',
  },
  right: { file: 'help.txt', match: '^ {2}(\\w+)' },
});

describe('mirrors', () => {
  it('reads a region’s values from code lines, split and renamed', () => {
    expect([...extract(entry().left, tracked, read)]).toEqual(['kill', 'next', 'prev']);
    const side = {
      file: 'a.rs',
      match: 'name: "(\\w+)", changes: (\\w+)',
      map: { true: 'yes' },
    };
    expect([...extract(side, [], () => 'name: "kill", changes: true')]).toEqual(['kill yes']);
  });

  it('reads every source file under a prefix, no test or story', () => {
    const all = ['ui/a.ts', 'ui/__tests__/b.ts', 'ui/c.test.tsx', 'ui/stories/d.ts', 'cli.sh'];
    expect(sideFiles({ under: 'ui/' }, all)).toEqual(['ui/a.ts']);
  });

  it('passes two equal sides, and fails a value either one lacks', () => {
    expect(judge(entry(), tracked, read)).toEqual([]);
    const drifted = (file) => (file === 'help.txt' ? '  kill\n  next\n  swap\n' : files[file]);
    expect(judge(entry(), tracked, drifted)).toEqual([
      '[mirrors] verbs (help lists every verb): "prev" is in cli.sh and not in help.txt.',
      '[mirrors] verbs (help lists every verb): "swap" is in help.txt and not in cli.sh.',
    ]);
  });

  it('lets a subset’s right side say more, and not its left', () => {
    const more = (file) => `${files[file]}${file === 'help.txt' ? '  swap\n' : ''}`;
    expect(judge({ ...entry(), relation: 'subset' }, tracked, more)).toEqual([]);
    const less = (file) => (file === 'help.txt' ? '  kill\n  next\n' : files[file]);
    expect(judge({ ...entry(), relation: 'subset' }, tracked, less)).toHaveLength(1);
  });

  it('allows what `only` names while it is true', () => {
    const short = (file) => (file === 'help.txt' ? '  kill\n  next\n' : files[file]);
    const allowed = entry();
    allowed.left.only = ['prev'];
    expect(judge(allowed, tracked, short)).toEqual([]);
    expect(judge(allowed, tracked, read)).toEqual([
      '[mirrors] verbs (help lists every verb): bin/ci/mirrors.json lists "prev" in left.only for nothing: drop it.',
    ]);
  });

  it('fails a side that finds nothing, or whose region is gone', () => {
    for (const broken of [{ match: 'nothing-(here)' }, { within: 'moved\\{(.*)\\}' }]) {
      const stale = entry();
      Object.assign(stale.left, broken);
      const errors = judge(stale, tracked, read);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('Point bin/ci/mirrors.json at where the values are now.');
    }
  });
});
