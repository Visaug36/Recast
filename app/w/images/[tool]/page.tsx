import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import ImageToolScreen from '@/components/images/ImageToolScreen';
import type { ImageToolSlug } from '@/lib/images/tools';
import { IMAGE_TOOLS, imageTool, imageToolSlug } from '@/lib/workspaces';

/** One page per image tool, written at build time. Nothing else is served. */
export function generateStaticParams() {
  return IMAGE_TOOLS.map((tool) => ({ tool: imageToolSlug(tool) }));
}

export const dynamicParams = false;

interface Props {
  params: Promise<{ tool: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tool = imageTool((await params).tool);
  if (!tool) return {};
  return {
    title: tool.name,
    description: `${tool.blurb} Every image stays in your browser.`,
  };
}

export default async function ImageToolPage({ params }: Props) {
  const slug = (await params).tool;
  if (!imageTool(slug)) notFound();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <ImageToolScreen slug={slug as ImageToolSlug} />
      </main>
      <SiteFooter />
    </div>
  );
}
