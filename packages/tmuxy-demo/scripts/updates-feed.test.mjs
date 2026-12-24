import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFeed } from './updates-feed.mjs';
import { parseUpdate, readUpdates } from './updates.mjs';

const UPDATES = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'updates');

const source = (front, body = 'text') => `---\n${front.join('\n')}\n---\n\n${body}\n`;

describe('parseUpdate', () => {
  it('reads the front matter, keeping a colon inside a value', () => {
    const front = ['title: tmuxy 0.2.0: panes & <tabs>', 'date: 2027-01-02', 'summary: One line.'];
    expect(parseUpdate('0.2.0', source(front))).toEqual({
      version: '0.2.0',
      anchor: 'v0-2-0',
      title: 'tmuxy 0.2.0: panes & <tabs>',
      date: '2027-01-02',
      summary: 'One line.',
      body: 'text',
    });
  });

  it('refuses an entry the page could not show', () => {
    const front = ['title: a', 'date: 2027-01-02', 'summary: b'];
    expect(() => parseUpdate('draft', source(front))).toThrow('not a version');
    expect(() => parseUpdate('1.0.0"><script>', source(front))).toThrow('not a version');
    expect(() => parseUpdate('1.0.0', 'no front matter')).toThrow('no front matter');
    expect(() => parseUpdate('1.0.0', source(['title: a', 'date: 2027-01-02']))).toThrow(
      'no summary',
    );
    expect(() => parseUpdate('1.0.0', source(['title: a', 'date: soon', 'summary: b']))).toThrow(
      'date is not',
    );
  });
});

describe('the feed', () => {
  it('carries the whole entry, escaped, with links that work outside the site', () => {
    const front = ['title: panes & <tabs>', 'date: 2027-01-02', 'summary: One line.'];
    const body = '**Bold** and [compare](/compare).\n\n![a pane](/screencasts/a.gif)';
    const feed = buildFeed([parseUpdate('0.2.0', source(front, body))]);
    expect(feed).toContain('<title>panes &amp; &lt;tabs&gt;</title>');
    expect(feed).toContain('<link>https://tmuxy.sh/updates#v0-2-0</link>');
    expect(feed).toContain('<pubDate>Sat, 02 Jan 2027 12:00:00 GMT</pubDate>');
    expect(feed).toContain('&lt;strong&gt;Bold&lt;/strong&gt;');
    expect(feed).toContain('href=&quot;https://tmuxy.sh/compare&quot;');
    expect(feed).toContain('src=&quot;https://tmuxy.sh/screencasts/a.gif&quot;');
  });

  it('has every entry in updates/, newest first by version number', () => {
    const updates = readUpdates(UPDATES);
    expect(updates).toHaveLength(readdirSync(UPDATES).length);
    const versions = updates.map(({ version }) => version);
    expect(versions.indexOf('0.1.11')).toBeLessThan(versions.indexOf('0.1.9'));
    const feed = buildFeed(updates);
    for (const { anchor } of updates) expect(feed).toContain(`/updates#${anchor}</guid>`);
  });
});
