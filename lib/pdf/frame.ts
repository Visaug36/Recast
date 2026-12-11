import { degrees, type PDFPage } from 'pdf-lib';
import type { Box, Rotation } from './types';

/** A page rotation, reduced to 0, 90, 180 or 270. */
export function rotationOf(page: PDFPage): Rotation {
  const turns = Math.round(page.getRotation().angle / 90);
  return ((((turns % 4) + 4) % 4) * 90) as Rotation;
}

/**
 * The page as the reader sees it.
 *
 * A PDF page has its own coordinates — origin bottom left, y up — and then a
 * crop box and a /Rotate that decide what a viewer shows. Every tool that puts
 * something on a page (a number, a signature, a crop) is asked about the page
 * the person saw, so it works in this visible frame — `width` across, `height`
 * up, origin at the bottom left of what is shown — and `toPage` maps a point
 * back. `angle` is how far drawn text or images must turn to read upright.
 */
export interface VisibleFrame {
  width: number;
  height: number;
  angle: number;
  toPage: (x: number, y: number) => { x: number; y: number };
}

export function visibleFrame(page: PDFPage): VisibleFrame {
  const crop = page.getCropBox();
  const rotation = rotationOf(page);
  const { x: cx, y: cy, width: cw, height: ch } = crop;

  switch (rotation) {
    case 90:
      // Shown turned a quarter clockwise: the page's up is the reader's right.
      return {
        width: ch,
        height: cw,
        angle: 90,
        toPage: (x, y) => ({ x: cx + cw - y, y: cy + x }),
      };
    case 180:
      return {
        width: cw,
        height: ch,
        angle: 180,
        toPage: (x, y) => ({ x: cx + cw - x, y: cy + ch - y }),
      };
    case 270:
      return {
        width: ch,
        height: cw,
        angle: 270,
        toPage: (x, y) => ({ x: cx + y, y: cy + ch - x }),
      };
    default:
      return {
        width: cw,
        height: ch,
        angle: 0,
        toPage: (x, y) => ({ x: cx + x, y: cy + y }),
      };
  }
}

/**
 * A box given from the top left as fractions, as the visible frame's
 * bottom-left corner and size in points.
 */
export function boxInFrame(frame: VisibleFrame, box: Box) {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const x0 = clamp(box.x);
  const y0 = clamp(box.y);
  const x1 = clamp(box.x + box.w);
  const y1 = clamp(box.y + box.h);
  return {
    x: x0 * frame.width,
    y: (1 - y1) * frame.height,
    width: (x1 - x0) * frame.width,
    height: (y1 - y0) * frame.height,
  };
}

export const upright = (frame: VisibleFrame) => degrees(frame.angle);
