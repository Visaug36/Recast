import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import ReadText from '@/components/ocr/ReadText';

export const metadata: Metadata = {
  title: 'Read text (OCR)',
  description:
    'Turn photos, scans and scanned PDFs into English text you can edit, a searchable PDF or a Word file. The pictures are read in your browser and never uploaded.',
};

export default function ReadTextPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <ReadText />
      </main>
      <SiteFooter />
    </div>
  );
}
