import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import QrMaker from '@/components/qr/QrMaker';

export const metadata: Metadata = {
  title: 'Make a QR code',
  description:
    'Make QR codes for links, Wi-Fi, contacts, events and more, styled your way and checked to scan. Made in your browser.',
};

export default function Page() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <QrMaker />
      </main>
      <SiteFooter />
    </div>
  );
}
