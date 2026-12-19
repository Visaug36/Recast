import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import DocumentEditor from '@/components/text/DocumentEditor';

export const metadata: Metadata = {
  title: 'Write a document',
  description:
    'Write with headings, lists, tables and pictures, and save it as Word, PDF or Markdown. Written in your browser.',
};

export default function Page() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <DocumentEditor />
      </main>
      <SiteFooter />
    </div>
  );
}
