import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

/** /robots.txt: crawl everything, and here is the sitemap. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: 'https://tmuxy.sh/sitemap.xml',
  };
}
