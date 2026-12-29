// The guides of tmuxy.sh/guides: the pages of docs/wiki/, which the GitHub
// wiki serves too. GitHub keeps search engines out of the wiki, so these
// pages are the ones a search can find.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readWiki, slugify, summarize } from './agent-docs.mjs';

const HOME = 'Home';

/** What a search result calls a guide whose page name doesn't say what it
 *  answers. The page's own heading stays the wiki's name. */
export const SEARCH_TITLES = {
  'AI-Agents': 'See which Claude Code session is waiting for you in tmux',
  'Coming-from-herdr': 'A herdr alternative on top of tmux',
  'Desktop-or-Web': 'tmux in a desktop app or a web UI',
  'Phone-and-Tablet': "Use tmux from your phone's browser",
};

/** The path of a wiki page on the site. Its Home is the index. */
export const guidePath = (page) =>
  page === HOME ? '/guides' : `/guides/${page.toLowerCase().replace(/ /g, '-')}`;

/** Fenced blocks and code spans, where `[[` is TOML or shell, or a wiki link. */
const CODE_OR_LINK =
  /^(?:`{3,}|~{3,})[\s\S]*?^(?:`{3,}|~{3,})[^\n]*$|(`+)[^`][\s\S]*?\1|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/gm;

/** A wiki page as plain markdown: `[[Text|Page]]` as a link to that guide, and
 *  GitHub's `> [!WARNING]` as words. Throws on a link to no page. */
export function toMarkdown(source, pages) {
  return source
    .replace(CODE_OR_LINK, (whole, _ticks, text, target) => {
      if (text === undefined) return whole;
      const page = (target ?? text).trim();
      const path = guidePath(page);
      if (!pages.some((name) => guidePath(name) === path)) {
        throw new Error(`docs/wiki: [[${page}]] names no page`);
      }
      return `[${text}](${path})`;
    })
    .replace(/^> \[!([A-Z]+)\]$/gm, (_, kind) => `> **${kind[0]}${kind.slice(1).toLowerCase()}:**`);
}

/** Every guide, and the list of them all from the wiki's sidebar. */
export function readGuides(wikiDir) {
  const wiki = readWiki(wikiDir);
  const pages = wiki.map(({ page }) => page);
  return {
    sidebar: toMarkdown(readFileSync(join(wikiDir, '_Sidebar.md'), 'utf8'), pages),
    guides: wiki.map(({ page, markdown }) => ({
      path: guidePath(page),
      slug: page === HOME ? null : guidePath(page).slice('/guides/'.length),
      title: page === HOME ? 'tmuxy guides' : page.replace(/-/g, ' '),
      searchTitle: SEARCH_TITLES[page],
      description: summarize(markdown),
      body: toMarkdown(markdown, pages),
    })),
  };
}

const textOf = (node) => node.value ?? (node.children ?? []).map(textOf).join('');

/** A rehype plugin: the anchors GitHub gives a page's headings. */
export function headingIds() {
  return (tree) => {
    const seen = new Map();
    for (const node of tree.children) {
      if (!/^h[1-6]$/.test(node.tagName ?? '')) continue;
      const base = slugify(textOf(node));
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      node.properties = { ...node.properties, id: count === 0 ? base : `${base}-${count}` };
    }
  };
}
