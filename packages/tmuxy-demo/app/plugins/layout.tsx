import type { Metadata } from 'next';

const TITLE = 'Plugins for tmuxy, the tmux GUI';
const DESCRIPTION =
  'Plugins that add menu items, keys, links, themes and commands to tmuxy. See what each one can do before you install it.';

// The page is a client component, which cannot export metadata itself.
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    url: '/plugins',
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

export default function PluginsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
