import { PDFDocument } from 'pdf-lib';
import type { OutputFile } from '@/lib/registry/types';
import type { PageLayout } from './layout';
import type { Output } from './types';

/** One page, ready to place: encoded bytes and where they go. */
export interface PreparedPage {
  bytes: Uint8Array;
  type: 'jpg' | 'png';
  layout: PageLayout;
  /** The source's name without its extension, for one-PDF-per-image output. */
  stem: string;
}

/**
 * Writes prepared pages into one PDF, or one PDF each.
 *
 * Kept apart from the decoding so it runs in Node: the tests build PDFs from
 * real JPEG and PNG files and read them back with pdf.js, which is the check
 * that the layout maths and the embedding agree.
 */
export async function assemble(
  pages: readonly PreparedPage[],
  output: Output,
  combinedName: string,
): Promise<OutputFile[]> {
  if (output === 'combined') {
    const doc = await newDocument();
    for (const page of pages) await place(doc, page);
    return [{ blob: pdfBlob(await doc.save()), filename: combinedName }];
  }

  const files: OutputFile[] = [];
  for (const page of pages) {
    const doc = await newDocument();
    await place(doc, page);
    files.push({ blob: pdfBlob(await doc.save()), filename: `${page.stem}.pdf` });
  }
  return files;
}

async function newDocument() {
  const doc = await PDFDocument.create();
  // pdf-lib names itself as the producer by default. Recast made the file.
  doc.setProducer('Recast');
  doc.setCreator('Recast');
  return doc;
}

async function place(doc: PDFDocument, page: PreparedPage) {
  const image =
    page.type === 'jpg' ? await doc.embedJpg(page.bytes) : await doc.embedPng(page.bytes);
  const pdfPage = doc.addPage(page.layout.page);
  pdfPage.drawImage(image, page.layout.box);
}

function pdfBlob(bytes: Uint8Array): Blob {
  // A copy into a plain ArrayBuffer: Blob's typing refuses a view over a
  // SharedArrayBuffer, and pdf-lib does not promise which one it returns.
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

/** The combined file's name: the photo's own for one, a plain one for several. */
export function combinedFilename(stems: readonly string[]): string {
  return stems.length === 1 ? `${stems[0]}.pdf` : 'images.pdf';
}

export function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, '') || 'image';
}
