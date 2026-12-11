import { describe, expect, it } from 'vitest';
import { find } from '../routing';
import { runRoute } from '../run-route';
import type { Progress } from '../types';
import { pdfDocument, renderPdf } from './_pdf';

/**
 * The runner stops a job that goes a minute without reporting progress. pdfmake
 * lays out and draws a whole document in one go, so a book turned into a PDF
 * used to say nothing for that whole time, and on a phone a long book was
 * stopped while it was still working. These pin that the writer keeps talking.
 */

const WORDS = 'the river ran past an old mill and on toward the sea'.split(' ');

function book(chapters: number, paragraphs: number): string {
  let markdown = '';
  for (let c = 0; c < chapters; c += 1) {
    markdown += `# Chapter ${c + 1}\n\n`;
    for (let p = 0; p < paragraphs; p += 1) {
      const line = Array.from(
        { length: 80 },
        (_, w) => WORDS[(c + p + w) % WORDS.length],
      );
      markdown += `${line.join(' ')}\n\n`;
    }
  }
  return markdown;
}

describe('writing a PDF reports progress', () => {
  it('reports while pdfmake draws, and stops when the document is done', async () => {
    const content = Array.from({ length: 400 }, (_, i) => ({
      text: `Paragraph ${i}. ${WORDS.join(' ')}`,
    }));
    const seen: Progress[] = [];
    await renderPdf(pdfDocument(content), (progress) => seen.push(progress));

    expect(seen.length).toBeGreaterThan(20);
    expect(seen.every((progress) => progress.phase === 'writing')).toBe(true);

    // pdfmake keeps one callback for every document, so the next one must not
    // report into this job's function.
    const before = seen.length;
    await renderPdf(pdfDocument(content));
    expect(seen.length).toBe(before);
  });

  it('keeps reporting through the PDF step of EPUB to PDF', async () => {
    const markdown = new File([book(6, 25)], 'novel.md', { type: 'text/markdown' });
    const epub = await runRoute(find('md', 'epub')!, markdown);
    const input = new File([epub.files[0]!.blob], 'novel.epub', {
      type: 'application/epub+zip',
    });

    const seen: Progress[] = [];
    const result = await runRoute(find('epub', 'pdf')!, input, (progress) =>
      seen.push(progress),
    );

    expect(result.files[0]!.filename).toBe('novel.pdf');
    const writing = seen.filter((p) => p.step === 2 && p.phase === 'writing');
    expect(writing.length).toBeGreaterThan(20);
  });
});
