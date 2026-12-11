import type { Metadata } from 'next';
import { Suspense } from 'react';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import OpenScreen from '@/components/pwa/OpenScreen';

export const metadata: Metadata = {
  title: 'Open files',
  description: 'Files shared to Recast or opened with it, waiting for a tool.',
  robots: { index: false },
};

export default function OpenPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        {/* The query string only exists in the browser, so the page waits for it. */}
        <Suspense>
          <OpenScreen />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
