import { type PDFDocument, type PDFImage, StandardFonts } from 'pdf-lib';
import { fail } from '@/lib/registry/shared';
import { checkDrawable, drawVisibleImage, drawVisibleText, imageKind } from './draw';
import { visibleFrame, type VisibleFrame } from './frame';
import { pageSet } from './ranges';
import type { Align, Corner, NumberStyle, StampSettings } from './types';

/** Distance from the page edge to a number, header or footer, in points. */
export const MARGIN = 36;
const SMALL = 10;

export function numberLabel(style: NumberStyle, n: number, total: number): string {
  switch (style) {
    case 'n-of-total':
      return `${n} of ${total}`;
    case 'page-n':
      return `Page ${n}`;
    default:
      return String(n);
  }
}

export function fillTokens(text: string, page: number, total: number): string {
  return text.replaceAll('{page}', String(page)).replaceAll('{total}', String(total));
}

function alignedX(frame: VisibleFrame, width: number, align: Align) {
  if (align === 'left') return MARGIN;
  if (align === 'right') return frame.width - MARGIN - width;
  return (frame.width - width) / 2;
}

function cornerAlign(corner: Corner): Align {
  if (corner.endsWith('left')) return 'left';
  if (corner.endsWith('right')) return 'right';
  return 'center';
}

/**
 * Page numbers, a header and footer, and a watermark, drawn on the pages a
 * range picks. Everything is placed on the page as the reader sees it, so a
 * page stored sideways gets its number at the bottom the reader sees.
 */
export async function stamp(doc: PDFDocument, settings: StampSettings): Promise<void> {
  const { numbers, header, footer, watermark } = settings;
  if (!numbers && !header?.text.trim() && !footer?.text.trim() && !watermark) {
    fail('Choose something to add: page numbers, a header, a footer or a watermark.');
  }
  const pages = doc.getPages();
  const chosen = [...pageSet(settings.pages, pages.length)].sort((a, b) => a - b);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const start = numbers?.start ?? 1;
  const total = start - 1 + chosen.length;

  if (header?.text) checkDrawable(font, fillTokens(header.text, total, total), 'header');
  if (footer?.text) checkDrawable(font, fillTokens(footer.text, total, total), 'footer');

  let image: PDFImage | undefined;
  if (watermark?.kind === 'text') {
    if (!watermark.text.trim()) fail('Type the watermark text.');
    checkDrawable(bold, watermark.text, 'watermark');
  } else if (watermark?.kind === 'image') {
    const bytes = new Uint8Array(await watermark.image.arrayBuffer());
    const kind = imageKind(bytes);
    if (!kind) fail('The watermark image must be a PNG or a JPEG.');
    image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  }

  chosen.forEach((index, i) => {
    const page = pages[index]!;
    const frame = visibleFrame(page);
    const n = start + i;

    if (watermark?.kind === 'text') {
      const size = watermark.size;
      const width = bold.widthOfTextAtSize(watermark.text, size);
      const turn = watermark.diagonal
        ? (Math.atan2(frame.height, frame.width) * 180) / Math.PI
        : 0;
      const rad = (turn * Math.PI) / 180;
      // Centre the line: step back half its length along its slope, and down
      // by a third of its height across it.
      const cx = frame.width / 2;
      const cy = frame.height / 2;
      const drop = size * 0.35;
      const at = {
        x: cx - (width / 2) * Math.cos(rad) + drop * Math.sin(rad),
        y: cy - (width / 2) * Math.sin(rad) - drop * Math.cos(rad),
      };
      drawVisibleText(page, frame, watermark.text, at, {
        font: bold,
        size,
        opacity: watermark.opacity,
        turn,
        gray: 0.5,
      });
    } else if (watermark?.kind === 'image' && image) {
      const width = frame.width * watermark.scale;
      const height = (width * image.height) / image.width;
      drawVisibleImage(
        page,
        frame,
        image,
        { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height },
        watermark.opacity,
      );
    }

    const line = (text: string, align: Align, y: number) => {
      const width = font.widthOfTextAtSize(text, SMALL);
      drawVisibleText(
        page,
        frame,
        text,
        { x: alignedX(frame, width, align), y },
        {
          font,
          size: SMALL,
        },
      );
    };
    if (header?.text.trim()) {
      line(
        fillTokens(header.text, n, total),
        header.align,
        frame.height - MARGIN + 8 - SMALL,
      );
    }
    if (footer?.text.trim())
      line(fillTokens(footer.text, n, total), footer.align, MARGIN - 8);
    if (numbers) {
      const label = numberLabel(numbers.style, n, total);
      const top = numbers.position.startsWith('top');
      // A number sits one line inside the header or footer when both are there.
      const clash = top ? header?.text.trim() : footer?.text.trim();
      const y = top
        ? frame.height - MARGIN + 8 - SMALL - (clash ? SMALL + 6 : 0)
        : MARGIN - 8 + (clash ? SMALL + 6 : 0);
      line(label, cornerAlign(numbers.position), y);
    }
  });
}
