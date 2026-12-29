import type { Metadata } from 'next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { headingIds } from '@/scripts/guides.mjs';

export interface GuidePage {
  path: string;
  title: string;
  searchTitle?: string;
  description: string;
  body: string;
}

const muted = { color: 'var(--text-muted, #8a8a8a)' };

/** The title and description a search result or a shared link shows. */
export function guideMetadata({ path, title, searchTitle, description }: GuidePage): Metadata {
  const full =
    path === '/guides'
      ? 'tmuxy guides: using the tmux GUI'
      : `${searchTitle ?? title} - tmuxy guide`;
  return {
    title: full,
    description,
    openGraph: {
      type: 'article',
      url: path,
      title: full,
      description,
      siteName: 'tmuxy',
      images: ['/og-image.png'],
    },
    twitter: {
      card: 'summary_large_image',
      title: full,
      description,
      images: ['/og-image.png'],
    },
  };
}

function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[headingIds]}>
      {children}
    </ReactMarkdown>
  );
}

/** One guide, with the list of them all beside it, or under it on a phone. */
export function Guide({ guide, sidebar }: { guide: GuidePage; sidebar: string }) {
  return (
    <div
      className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-10 px-4 py-10 lg:flex-row-reverse"
      style={{ color: 'var(--text-secondary, #c8c8c8)', lineHeight: 1.7, fontSize: '0.95rem' }}
    >
      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm" style={muted}>
          <a href="/" className="landing-github-link underline">
            tmuxy
          </a>
          {guide.path !== '/guides' && (
            <>
              {' / '}
              <a href="/guides" className="landing-github-link underline">
                guides
              </a>
            </>
          )}
        </p>
        <h1 className="text-3xl font-bold" style={{ color: 'var(--accent-green, #8ec07c)' }}>
          {guide.title}
        </h1>
        <div className="prose-body guide-body">
          <Markdown>{guide.body}</Markdown>
        </div>
      </main>
      <nav aria-label="Guides" className="prose-body guide-nav text-sm lg:w-56 lg:shrink-0">
        <Markdown>{sidebar}</Markdown>
      </nav>
    </div>
  );
}
