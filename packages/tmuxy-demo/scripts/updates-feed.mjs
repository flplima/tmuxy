// /updates.xml, the RSS feed of the updates page: every entry in full, so a
// reader never has to leave their feed reader. Run before `next dev` and
// `next build`; the file is not in git.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import { readUpdates, SITE } from './updates.mjs';

const escapeXml = (text) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char],
  );

const pubDate = (day) => new Date(`${day}T12:00:00Z`).toUTCString();

/** Markdown as HTML that works away from the site: a feed reader has no page
 *  to resolve `/compare` or `/screencasts/x.gif` against. */
const toHtml = (markdown) =>
  renderToStaticMarkup(createElement(ReactMarkdown, null, markdown)).replace(
    /(href|src)="\/(?!\/)/g,
    `$1="${SITE}/`,
  );

export function buildFeed(updates) {
  const items = updates.flatMap(({ anchor, title, date, summary, body }) => {
    const url = `${SITE}/updates#${anchor}`;
    return [
      '    <item>',
      `      <title>${escapeXml(title)}</title>`,
      `      <link>${url}</link>`,
      `      <guid>${url}</guid>`,
      `      <pubDate>${pubDate(date)}</pubDate>`,
      `      <description>${escapeXml(summary)}</description>`,
      `      <content:encoded>${escapeXml(toHtml(body))}</content:encoded>`,
      '    </item>',
    ];
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>tmuxy updates</title>',
    `    <link>${SITE}/updates</link>`,
    `    <atom:link href="${SITE}/updates.xml" rel="self" type="application/rss+xml"/>`,
    '    <description>What is new in each tmuxy release, the GUI for tmux.</description>',
    '    <language>en</language>',
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const updates = readUpdates(join(root, 'updates'));
  writeFileSync(join(root, 'public', 'updates.xml'), buildFeed(updates));
  console.log(`updates feed: ${updates.length} releases into public/updates.xml`);
}
