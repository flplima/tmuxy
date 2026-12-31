import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { headingIds, readGuides, SEARCH_TITLES, toMarkdown } from './guides.mjs';

const WIKI = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docs', 'wiki');
const PAGES = ['Home', 'Quick-Start', 'Coming-from-Rex'];

describe('toMarkdown', () => {
  it('turns wiki links into links to the guides', () => {
    expect(toMarkdown('See [[Quick Start]], [[Rex|Coming from Rex]] or [[Home]].', PAGES)).toBe(
      'See [Quick Start](/guides/quick-start), [Rex](/guides/coming-from-rex) or [Home](/guides).',
    );
  });

  it('leaves code alone, where [[ is TOML', () => {
    const source = 'A `[[keys]]` table:\n\n```toml\n[[keys]]\nkey = "x"\n```\n\n[[Quick Start]]';
    expect(toMarkdown(source, PAGES)).toBe(
      source.replace('[[Quick Start]]', '[Quick Start](/guides/quick-start)'),
    );
  });

  it('writes a callout as words, and refuses a link to no page', () => {
    expect(toMarkdown('> [!WARNING]\n> Careful.', PAGES)).toBe('> **Warning:**\n> Careful.');
    expect(() => toMarkdown('[[Nowhere]]', PAGES)).toThrow('[[Nowhere]] names no page');
  });
});

describe('headingIds', () => {
  it('numbers a heading that comes twice, as GitHub does', () => {
    const h2 = (value) => ({ tagName: 'h2', children: [{ type: 'text', value }] });
    const tree = { children: [h2('Keys & menus'), { tagName: 'p' }, h2('Keys & menus')] };
    headingIds()(tree);
    expect(tree.children.map((node) => node.properties?.id)).toEqual([
      'keys--menus',
      undefined,
      'keys--menus-1',
    ]);
  });
});

describe('the wiki as guides', () => {
  const { guides, sidebar } = readGuides(WIKI);

  it('gives every page a path and a description of its own', () => {
    expect(guides.length).toBeGreaterThan(30);
    expect(new Set(guides.map(({ path }) => path)).size).toBe(guides.length);
    expect(guides.filter(({ description }) => !description).map(({ path }) => path)).toEqual([]);
  });

  it('gives every search title to a page that exists', () => {
    const titled = guides.filter(({ searchTitle }) => searchTitle);
    expect(titled.map(({ searchTitle }) => searchTitle).sort()).toEqual(
      Object.values(SEARCH_TITLES).sort(),
    );
  });

  it('lists every guide in the sidebar', () => {
    const missing = guides.filter(({ path }) => !sidebar.includes(`](${path})`));
    expect(missing.map(({ path }) => path)).toEqual([]);
  });
});
