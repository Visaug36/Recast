import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import WordCounter from '@/components/text/WordCounter';

export const metadata: Metadata = {
  title: 'Word counter',
  description:
    'Count words, characters, sentences and paragraphs, with reading and speaking time. Counted in your browser.',
};

export default function Page() {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">
        <WordCounter />
      </main>
      <SiteFooter />
    </div>
  );
}
