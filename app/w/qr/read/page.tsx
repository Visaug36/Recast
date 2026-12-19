import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import QrReader from '@/components/qr/QrReader';

export const metadata: Metadata = {
  title: 'Read a QR code',
  description:
    'Read a QR code with the camera, or from a picture or pasted screenshot. Read in your browser; nothing opens until you choose.',
};

export default function Page() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <QrReader />
      </main>
      <SiteFooter />
    </div>
  );
}
