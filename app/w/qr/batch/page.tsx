import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import QrMaker from '@/components/qr/QrMaker';

export const metadata: Metadata = {
  title: 'QR codes from a list',
  description:
    'One QR code for each line or CSV row, in the same style, as a ZIP of PNG and SVG files. Made in your browser.',
};

export default function Page() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <QrMaker batch />
      </main>
      <SiteFooter />
    </div>
  );
}
