import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import ImagesToPdf from '@/components/images/ImagesToPdf';

export const metadata: Metadata = {
  title: 'Images to PDF',
  description:
    'Turn photos into a PDF: crop, rotate, straighten and reorder them first. Every photo stays in your browser.',
};

export default function ImagesToPdfPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <ImagesToPdf />
      </main>
      <SiteFooter />
    </div>
  );
}
