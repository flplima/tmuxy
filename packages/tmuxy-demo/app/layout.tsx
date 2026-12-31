import type { Metadata } from 'next';
import Script from 'next/script';
import { GoogleAnalytics } from '@next/third-parties/google';
import './globals.css';

const SITE_URL = 'https://tmuxy.sh';
const TITLE = 'tmuxy: an open source GUI and web UI for tmux';
const DESCRIPTION =
  'An open source GUI for tmux, in the browser and on macOS and Linux. See which coding agent needs you, use the mouse, and pick a session up from your phone.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  // The docs for agents, built from docs/ by scripts/agent-docs.mjs.
  alternates: {
    // Resolved against each page's own path.
    canonical: './',
    types: {
      'text/plain': [
        { url: '/llms.txt', title: 'Index of the docs' },
        { url: '/llms-full.txt', title: 'Every doc in one file' },
      ],
      'application/json': '/search.json',
      'application/rss+xml': [{ url: '/updates.xml', title: 'tmuxy updates' }],
    },
  },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    title: TITLE,
    description: DESCRIPTION,
    siteName: 'tmuxy',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'tmuxy, a GUI for tmux',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: ['/og-image.png'],
  },
  keywords: [
    'tmux',
    'tmux GUI',
    'tmux web UI',
    'terminal',
    'devtools',
    'AI agents',
    'remote terminal',
  ],
  authors: [{ name: 'tmuxy' }],
  robots: 'index, follow',
};

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

// raw.githubusercontent.com: the plugin index /plugins reads (app/plugins/page.tsx).
const DEMO_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://*.googletagmanager.com blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://raw.githubusercontent.com blob: data:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// A visitor from before the demo ran on v86 alone may still have /coi-sw.js
// registered: the service worker that added COOP and COEP to every response
// here. A deleted script does not unregister it, so each page does, quietly;
// the next load is the plain page.
const UNREGISTER_SERVICE_WORKER =
  'navigator.serviceWorker?.getRegistration().then((r) => r?.unregister()).catch(() => {});';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark theme-dark">
      <head>
        <meta httpEquiv="Content-Security-Policy" content={DEMO_CSP} />
      </head>
      <body className="antialiased">
        <Script id="unregister-service-worker" strategy="afterInteractive">
          {UNREGISTER_SERVICE_WORKER}
        </Script>
        {children}
      </body>
      {GA_ID && <GoogleAnalytics gaId={GA_ID} />}
    </html>
  );
}
