import type { PDFDocument } from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { fail, note } from '@/lib/registry/shared';
import { drawVisibleImage, imageKind } from './draw';
import { boxInFrame, visibleFrame } from './frame';
import { pageSet } from './ranges';
import type { Box, PageBox } from './types';

/** Crops the chosen pages to a box drawn on the page as the reader sees it. */
export function crop(doc: PDFDocument, box: Box, pages: string): void {
  if (box.w < 0.02 || box.h < 0.02) fail('The crop box is too small. Drag it larger.');
  const all = doc.getPages();
  for (const index of pageSet(pages, all.length)) {
    const page = all[index]!;
    const frame = visibleFrame(page);
    const r = boxInFrame(frame, box);
    const a = frame.toPage(r.x, r.y);
    const b = frame.toPage(r.x + r.width, r.y + r.height);
    page.setCropBox(
      Math.min(a.x, b.x),
      Math.min(a.y, b.y),
      Math.abs(b.x - a.x),
      Math.abs(b.y - a.y),
    );
  }
}

export const CROP_NOTE = note(
  'Cropping hides what is outside the box; it is still in the file, and a PDF editor can show it again. To remove something for good, use Redact.',
);

/** Places one signature image in each box. */
export async function sign(
  doc: PDFDocument,
  signature: Blob,
  placements: readonly PageBox[],
): Promise<Warning[]> {
  if (placements.length === 0) fail('Place the signature on a page first.');
  const bytes = new Uint8Array(await signature.arrayBuffer());
  const kind = imageKind(bytes);
  if (!kind) fail('The signature must be a PNG or a JPEG picture.');
  const image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const pages = doc.getPages();
  for (const placement of placements) {
    const page = pages[placement.page];
    if (!page) fail(`There is no page ${placement.page + 1} to sign.`);
    const frame = visibleFrame(page);
    drawVisibleImage(page, frame, image, boxInFrame(frame, placement));
  }
  return [
    note(
      'This is a picture of a signature, which is what most forms ask for. It is not a certified digital signature, which needs a certificate Recast cannot issue.',
    ),
  ];
}
