import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import PdfToolScreen from '@/components/pdf/PdfToolScreen';
import { pdfTool, pdfToolSlug, PDF_TOOLS } from '@/lib/workspaces';

/** One page per PDF tool, written at build time. Nothing else is served. */
export function generateStaticParams() {
  return PDF_TOOLS.map((tool) => ({ tool: pdfToolSlug(tool) }));
}

export const dynamicParams = false;

interface Props {
  params: Promise<{ tool: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tool = pdfTool((await params).tool);
  if (!tool) return {};
  return {
    title: tool.name,
    description: `${tool.blurb} Every PDF stays in your browser.`,
  };
}

export default async function PdfToolPage({ params }: Props) {
  const slug = (await params).tool;
  if (!pdfTool(slug)) notFound();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <PdfToolScreen slug={slug} />
      </main>
      <SiteFooter />
    </div>
  );
}
