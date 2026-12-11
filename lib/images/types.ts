/**
 * Images to PDF: what a page is and how the PDF is laid out.
 *
 * Images are not registry formats. The registry describes document-to-document
 * edges, one file in and one file out; this tool takes many photos and edits
 * each one before it becomes a page. Image formats join the registry in Stage E,
 * when there are image-to-image conversions to route between.
 */

/**
 * What Recast can decode. HEIC only where the browser decodes it natively;
 * AVIF and GIF wherever the browser reads them, which is every current one.
 */
export type ImageKind = 'jpg' | 'png' | 'webp' | 'gif' | 'avif' | 'heic';

/** Quarter turns, clockwise. */
export type QuarterTurn = 0 | 1 | 2 | 3;

/**
 * A rectangle in the edited image, as fractions of its width and height.
 *
 * Fractions rather than pixels so the same crop means the same thing on the
 * small preview the page draws and on the full-size image the worker draws.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Everything a person can do to one image before it becomes a page. */
export interface PageEdit {
  /** Clockwise quarter turns. */
  turns: QuarterTurn;
  flipH: boolean;
  flipV: boolean;
  /** Small rotation to level a horizon, in degrees, -45 to 45. */
  straighten: number;
  /** In the turned, flipped and straightened image. */
  crop: Rect;
}

export const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };

export const NO_EDIT: PageEdit = {
  turns: 0,
  flipH: false,
  flipV: false,
  straighten: 0,
  crop: FULL,
};

export type PageSize = 'a4' | 'letter' | 'fit';
export type Orientation = 'auto' | 'portrait' | 'landscape';
export type Fit = 'contain' | 'cover';
export type Output = 'combined' | 'separate';

export interface PdfSettings {
  size: PageSize;
  orientation: Orientation;
  /** Margin on every side, in millimetres. */
  margin: number;
  fit: Fit;
  output: Output;
}

export const DEFAULT_SETTINGS: PdfSettings = {
  size: 'a4',
  orientation: 'auto',
  margin: 10,
  fit: 'contain',
  output: 'combined',
};

/** The margins offered. Millimetres, because that is what a printer asks for. */
export const MARGINS = [0, 5, 10, 20] as const;

/** One page as the worker receives it. */
export interface PageRequest {
  file: File;
  kind: ImageKind;
  edit: PageEdit;
}
