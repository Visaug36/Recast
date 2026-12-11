import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';
import { readPdf } from '@/lib/registry/converters/_pdfread';
import type { PdfDeps } from './engine';

/**
 * A PDF made for a test: one line of text per page, saying which page it is,
 * so a reordered or split file can be read back and checked.
 */
export async function makePdf(
  pages: readonly string[],
  options: { rotate?: number[]; size?: [number, number] } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pages.forEach((text, i) => {
    const page = doc.addPage(options.size ?? [400, 600]);
    page.drawText(text, { x: 40, y: 500, size: 18, font });
    const turn = options.rotate?.[i];
    if (turn) page.setRotation(degrees(turn));
  });
  return doc.save();
}

export function asFile(bytes: Uint8Array, name = 'test.pdf'): File {
  return new File([bytes as BlobPart], name, { type: 'application/pdf' });
}

/** The text of each page of a PDF, read back with pdf.js. */
export async function pageTexts(blob: Blob): Promise<string[]> {
  const { lines } = await readPdf(new File([blob], 'out.pdf'));
  const pages: string[] = [];
  for (const line of lines)
    pages[line.page - 1] = `${pages[line.page - 1] ?? ''} ${line.text}`.trim();
  return pages;
}

export const NO_PIXELS: PdfDeps = {
  codec: async () => null,
  render: async () => {
    throw new Error('no canvas in this test');
  },
  encode: async () => {
    throw new Error('no canvas in this test');
  },
};
