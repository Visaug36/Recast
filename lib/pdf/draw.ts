import { degrees, type PDFFont, type PDFImage, type PDFPage, rgb } from 'pdf-lib';
import { fail } from '@/lib/registry/shared';
import type { VisibleFrame } from './frame';

/**
 * Checks a line can be drawn in one of the fonts built into every PDF reader.
 *
 * Those fonts cover Western European letters only (WinAnsi). Arabic, Greek,
 * Cyrillic or Chinese text would need a font embedded in the file, which Recast
 * does not ship yet; saying so beats drawing boxes or nothing.
 */
export function checkDrawable(font: PDFFont, text: string, what: string): void {
  try {
    font.encodeText(text);
  } catch {
    fail(
      `The ${what} uses letters the built-in PDF font cannot draw. For now it takes Western European letters, numbers and punctuation only.`,
    );
  }
}

export interface TextStyle {
  font: PDFFont;
  size: number;
  opacity?: number;
  /** Extra turn on top of reading upright, counterclockwise in degrees. */
  turn?: number;
  gray?: number;
}

/** Draws a line whose baseline starts at a point of the visible frame. */
export function drawVisibleText(
  page: PDFPage,
  frame: VisibleFrame,
  text: string,
  at: { x: number; y: number },
  style: TextStyle,
) {
  const p = frame.toPage(at.x, at.y);
  const shade = style.gray ?? 0.2;
  page.drawText(text, {
    x: p.x,
    y: p.y,
    size: style.size,
    font: style.font,
    color: rgb(shade, shade, shade),
    opacity: style.opacity ?? 1,
    rotate: degrees(frame.angle + (style.turn ?? 0)),
  });
}

/** Draws an image into a box of the visible frame, upright to the reader. */
export function drawVisibleImage(
  page: PDFPage,
  frame: VisibleFrame,
  image: PDFImage,
  box: { x: number; y: number; width: number; height: number },
  opacity = 1,
) {
  const p = frame.toPage(box.x, box.y);
  page.drawImage(image, {
    x: p.x,
    y: p.y,
    width: box.width,
    height: box.height,
    opacity,
    rotate: degrees(frame.angle),
  });
}

/** PNG or JPEG, told from the first bytes rather than the file name. */
export function imageKind(bytes: Uint8Array): 'png' | 'jpg' | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}
