import { PDFDocument } from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { fail, lost, note } from '@/lib/registry/shared';
import { visibleFrame } from './frame';
import type { Box, PageBox } from './types';

/** Resolution a redacted page is redrawn at: sharp enough to read and print. */
export const REDACT_DPI = 200;

/**
 * Draws a page as a JPEG with black boxes painted into the pixels. The worker
 * does this with pdf.js; tests pass their own.
 */
export type Rasterizer = (page: number, boxes: readonly Box[]) => Promise<Uint8Array>;

/**
 * Redaction that removes, rather than covers.
 *
 * A black rectangle drawn over text leaves the text in the file, where copy and
 * paste or any text extractor still finds it. So every page with a redaction is
 * replaced by a picture of itself with the boxes burned in: there is no text
 * under the black because there is no text on the page at all. Pages without
 * redactions are copied into a fresh file, which also leaves behind the
 * document details, the outline and anything else that could repeat the text.
 */
export async function redact(
  source: PDFDocument,
  boxes: readonly PageBox[],
  rasterize: Rasterizer,
): Promise<{ doc: PDFDocument; warnings: Warning[] }> {
  const real = boxes.filter((b) => b.w > 0.001 && b.h > 0.001);
  if (real.length === 0) fail('Draw a box over what you want removed first.');
  const count = source.getPageCount();
  const byPage = new Map<number, Box[]>();
  for (const box of real) {
    if (box.page < 0 || box.page >= count) fail(`There is no page ${box.page + 1}.`);
    byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);
  }

  const out = await PDFDocument.create({ updateMetadata: false });
  const keep = source.getPageIndices().filter((i) => !byPage.has(i));
  const copied = new Map(
    (await out.copyPages(source, keep)).map((page, i) => [keep[i]!, page] as const),
  );

  for (let index = 0; index < count; index += 1) {
    const boxesHere = byPage.get(index);
    if (!boxesHere) {
      out.addPage(copied.get(index)!);
      continue;
    }
    const frame = visibleFrame(source.getPage(index));
    const jpeg = await rasterize(index, boxesHere);
    const image = await out.embedJpg(jpeg);
    const page = out.addPage([frame.width, frame.height]);
    page.drawImage(image, { x: 0, y: 0, width: frame.width, height: frame.height });
  }

  const pages = byPage.size;
  return {
    doc: out,
    warnings: [
      note(
        `${pages === 1 ? 'The redacted page is' : `The ${pages} redacted pages are`} now ${pages === 1 ? 'a picture' : 'pictures'}, so the boxed text is gone from the file, not just hidden. Other text on ${pages === 1 ? 'that page' : 'those pages'} can no longer be selected or searched.`,
      ),
      lost(
        'The bookmarks and document details were left out, and the redacted pages lost their links and form fields, so none of them can repeat what you removed.',
      ),
    ],
  };
}
