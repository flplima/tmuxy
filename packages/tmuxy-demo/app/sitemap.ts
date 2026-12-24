import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

/** /sitemap.xml: every page of the site. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: 'https://tmuxy.sh/' },
    { url: 'https://tmuxy.sh/plugins' },
    { url: 'https://tmuxy.sh/compare' },
    { url: 'https://tmuxy.sh/updates' },
  ];
}
