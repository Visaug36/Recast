/**
 * Scanner mode: a photo of a page in, a flat, clean page out.
 *
 * Everything here works on plain RGBA arrays, so the maths runs in Node for the
 * tests and in the worker for real, and never touches the page's main thread.
 */

/** A point as fractions of the photo's width and height, origin at the top left. */
export interface Point {
  x: number;
  y: number;
}

/**
 * The page's four corners, in order: top left, top right, bottom right,
 * bottom left. Fractions, like a crop, so the corners a person drags on the
 * small preview are the same corners the worker uses on the full photo.
 */
export type Quad = readonly [Point, Point, Point, Point];

/** What the page looks like after it is flattened. */
export type ScanFilter = 'original' | 'grayscale' | 'document' | 'enhance';

export const FILTERS: readonly ScanFilter[] = [
  'original',
  'grayscale',
  'document',
  'enhance',
];

/** Pixels, four bytes each: red, green, blue, alpha. */
export interface Raster {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** The corners used when the page's edges cannot be found: a 6% inset. */
export const INSET_QUAD: Quad = [
  { x: 0.06, y: 0.06 },
  { x: 0.94, y: 0.06 },
  { x: 0.94, y: 0.94 },
  { x: 0.06, y: 0.94 },
];

/** One scanned page as the worker receives it to make the PDF. */
export interface ScanPageRequest {
  file: File;
  quad: Quad;
  filter: ScanFilter;
}

/**
 * A4 or Letter. A scan has no natural page size of its own: a photo's pixels
 * say nothing about how big the paper was, so "fit to the photo" would print a
 * twelve-megapixel phone shot at over a metre wide.
 */
export type ScanPageSize = 'a4' | 'letter';

export interface ScanSettings {
  size: ScanPageSize;
  /** Millimetres on every side. */
  margin: number;
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = { size: 'a4', margin: 0 };

/** What the worker found in a photo, and a small copy to edit it on. */
export interface ScanDetection {
  /** Undefined when no page edges stood out; the screen then uses the inset. */
  quad: Quad | undefined;
  /** The photo, upright and at most 1400 px on its long side, as a JPEG. */
  working: Blob;
  /** The full photo's upright size, in pixels. */
  width: number;
  height: number;
}
