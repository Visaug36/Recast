import type { PdfSettings, Rect } from './types';

/** Points per millimetre. PDF measures in points, 72 to the inch. */
export const PT_PER_MM = 72 / 25.4;

/** A4 and US Letter, portrait, in points. */
export const PAGE_PT = {
  a4: [595.28, 841.89],
  letter: [612, 792],
} as const;

/**
 * Points per pixel when the page is the picture's own size.
 *
 * 0.75 is 96 pixels to the inch, which is what a browser calls a CSS inch, so a
 * screenshot comes out at the size it looked on screen.
 */
export const PT_PER_PX = 0.75;

/** The largest page a PDF reader is required to open: 200 inches. */
export const MAX_PAGE_PT = 14_400;

export interface PageLayout {
  /** Page width and height in points. */
  page: [number, number];
  /** Where the image is drawn, in points, origin at the bottom left. */
  box: { x: number; y: number; width: number; height: number };
  /**
   * For `cover`: the part of the image that fills the box. The rest is cut
   * before the image is placed, rather than drawn and hidden, so a cropped-off
   * strip is not quietly kept in the file.
   */
  crop?: Rect;
}

/** Lays out one picture of `width` × `height` pixels on one page. */
export function layoutPage(
  width: number,
  height: number,
  settings: PdfSettings,
): PageLayout {
  const margin = Math.max(0, settings.margin) * PT_PER_MM;

  if (settings.size === 'fit') {
    let w = width * PT_PER_PX;
    let h = height * PT_PER_PX;
    const limit = MAX_PAGE_PT - 2 * margin;
    const shrink = Math.min(1, limit / w, limit / h);
    w *= shrink;
    h *= shrink;
    return {
      page: [w + 2 * margin, h + 2 * margin],
      box: { x: margin, y: margin, width: w, height: h },
    };
  }

  const [short, long] = PAGE_PT[settings.size];
  const landscape =
    settings.orientation === 'landscape' ||
    (settings.orientation === 'auto' && width > height);
  const page: [number, number] = landscape ? [long, short] : [short, long];

  // A margin wider than half the page would leave nothing; keep a sliver.
  const cw = Math.max(1, page[0] - 2 * margin);
  const ch = Math.max(1, page[1] - 2 * margin);
  const mx = (page[0] - cw) / 2;
  const my = (page[1] - ch) / 2;

  if (settings.fit === 'cover') {
    const box = cw / ch;
    const image = width / height;
    const crop: Rect =
      image > box
        ? { x: (1 - box / image) / 2, y: 0, w: box / image, h: 1 }
        : { x: 0, y: (1 - image / box) / 2, w: 1, h: image / box };
    const exact = crop.w === 1 && crop.h === 1;
    return {
      page,
      box: { x: mx, y: my, width: cw, height: ch },
      ...(exact ? {} : { crop }),
    };
  }

  const scale = Math.min(cw / width, ch / height);
  const w = width * scale;
  const h = height * scale;
  return {
    page,
    box: { x: mx + (cw - w) / 2, y: my + (ch - h) / 2, width: w, height: h },
  };
}

/** Intersects a crop with a further crop measured inside it. */
export function within(outer: Rect, inner: Rect): Rect {
  return {
    x: outer.x + inner.x * outer.w,
    y: outer.y + inner.y * outer.h,
    w: inner.w * outer.w,
    h: inner.h * outer.h,
  };
}
