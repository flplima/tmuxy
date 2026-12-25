/** tmuxy.sh/guides/<slug>: one page of docs/wiki/. */

import { notFound } from 'next/navigation';
import { Guide, guideMetadata } from '@/components/Guide';
import { guides, sidebar } from '@/lib/guides';

export const dynamicParams = false;

interface Props {
  params: Promise<{ slug: string }>;
}

export const generateStaticParams = () => guides.flatMap(({ slug }) => (slug ? [{ slug }] : []));

const find = async ({ params }: Props) => {
  const { slug } = await params;
  return guides.find((guide) => guide.slug === slug) ?? notFound();
};

export const generateMetadata = async (props: Props) => guideMetadata(await find(props));

export default async function GuideBySlug(props: Props) {
  return <Guide guide={await find(props)} sidebar={sidebar} />;
}
