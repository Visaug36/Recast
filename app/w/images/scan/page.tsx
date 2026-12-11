import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import Scanner from '@/components/scan/Scanner';

export const metadata: Metadata = {
  title: 'Scan to PDF',
  description:
    'Photograph notes and exam sheets and get a flat, clean PDF: edges found, perspective corrected, shadows removed. Every photo stays in your browser.',
};

export default function ScanPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <Scanner />
      </main>
      <SiteFooter />
    </div>
  );
}
