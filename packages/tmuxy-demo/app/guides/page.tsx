/** tmuxy.sh/guides: the wiki's Home, the way into every guide. */

import { notFound } from 'next/navigation';
import { Guide, guideMetadata } from '@/components/Guide';
import { guides, sidebar } from '@/lib/guides';

const home = guides.find(({ slug }) => slug === null) ?? notFound();

export const metadata = guideMetadata(home);

export default function Guides() {
  return <Guide guide={home} sidebar={sidebar} />;
}
