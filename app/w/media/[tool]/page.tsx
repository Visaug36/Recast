import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import MediaToolScreen from '@/components/media/MediaToolScreen';
import { MEDIA_TOOLS, mediaTool, mediaToolSlug } from '@/lib/workspaces';

/** One page per Media tool, written at build time. Nothing else is served. */
export function generateStaticParams() {
  return MEDIA_TOOLS.map((tool) => ({ tool: mediaToolSlug(tool) }));
}

export const dynamicParams = false;

interface Props {
  params: Promise<{ tool: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tool = mediaTool((await params).tool);
  if (!tool) return {};
  return {
    title: tool.name,
    description: `${tool.blurb} Every file stays in your browser.`,
  };
}

export default async function MediaToolPage({ params }: Props) {
  const slug = (await params).tool;
  if (!mediaTool(slug)) notFound();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <MediaToolScreen
          slug={slug as 'convert' | 'audio' | 'trim' | 'compress' | 'gif'}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
