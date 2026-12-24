/**
 * tmuxy.sh/updates: what is new in each release, newest first, from the
 * markdown in updates/. The same entries are the RSS feed, /updates.xml.
 */

import { join } from 'node:path';
import type { Metadata } from 'next';
import ReactMarkdown from 'react-markdown';
import { readUpdates } from '@/scripts/updates.mjs';

const TITLE = 'tmuxy updates: what is new in the tmux GUI';
const DESCRIPTION =
  'What changed in each tmuxy release, newest first. Follow along by RSS, every entry in full.';
const RELEASES = 'https://github.com/flplima/tmuxy/releases';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    url: '/updates',
    title: TITLE,
    description: DESCRIPTION,
    siteName: 'tmuxy',
    images: ['/og-image.png'],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: ['/og-image.png'],
  },
};

const heading = { color: 'var(--accent-green, #8ec07c)' };
const muted = { color: 'var(--text-muted, #8a8a8a)' };

const longDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

export default function Updates() {
  const updates = readUpdates(join(process.cwd(), 'updates'));
  return (
    <main
      className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-12 px-4 py-10"
      style={{ color: 'var(--text-secondary, #c8c8c8)', lineHeight: 1.7, fontSize: '0.95rem' }}
    >
      <header className="flex flex-col gap-3">
        <p className="text-sm" style={muted}>
          <a href="/" className="landing-github-link underline">
            tmuxy
          </a>{' '}
          / updates
        </p>
        <h1 className="text-3xl font-bold" style={heading}>
          what&apos;s new in tmuxy
        </h1>
        <p>
          The changes you will notice in each release. Get the next one by{' '}
          <a href="/updates.xml" className="landing-github-link underline">
            RSS
          </a>
          , or try the{' '}
          <a href="/" className="landing-github-link underline">
            live demo
          </a>{' '}
          in your browser.
        </p>
      </header>

      {updates.map(({ version, anchor, title, date, body }) => (
        <article key={version} id={anchor} className="flex scroll-mt-6 flex-col gap-3">
          <p className="text-sm" style={muted}>
            <time dateTime={date}>{longDate(date)}</time>
          </p>
          <h2 className="text-2xl font-bold" style={heading}>
            <a href={`#${anchor}`} className="landing-github-link">
              {title}
            </a>
          </h2>
          <div className="update-body">
            <ReactMarkdown>{body}</ReactMarkdown>
          </div>
          <p className="text-sm">
            <a
              href={`${RELEASES}/tag/v${version}`}
              target="_blank"
              rel="noopener noreferrer"
              className="landing-github-link underline"
              style={muted}
            >
              v{version} on GitHub: downloads and every change
            </a>
          </p>
        </article>
      ))}

      <footer className="text-sm" style={muted}>
        <a
          href={RELEASES}
          target="_blank"
          rel="noopener noreferrer"
          className="landing-github-link underline"
        >
          Older releases on GitHub
        </a>
      </footer>
    </main>
  );
}
