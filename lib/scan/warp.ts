import type { Point, Quad, Raster } from './types';

/**
 * A projective transform as nine numbers, row by row, with the last one 1.
 * It maps (x, y) to ((h0x + h1y + h2) / w, (h3x + h4y + h5) / w), where
 * w = h6x + h7y + 1.
 */
export type Homography = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * The transform that sends each of four points to its partner.
 *
 * Eight unknowns, two equations per pair of points, solved by Gaussian
 * elimination with partial pivoting. Returns undefined when three of the
 * points line up, because then no such transform exists.
 */
export function homography(
  from: readonly Point[],
  to: readonly Point[],
): Homography | undefined {
  const rows: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    rows.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u]);
    rows.push([0, 0, 0, x, y, 1, -x * v, -y * v, v]);
  }

  for (let col = 0; col < 8; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < 8; r += 1) {
      if (Math.abs(rows[r]![col]!) > Math.abs(rows[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(rows[pivot]![col]!) < 1e-12) return undefined;
    [rows[col], rows[pivot]] = [rows[pivot]!, rows[col]!];

    const lead = rows[col]!;
    for (let r = 0; r < 8; r += 1) {
      if (r === col) continue;
      const row = rows[r]!;
      const factor = row[col]! / lead[col]!;
      if (factor === 0) continue;
      for (let c = col; c < 9; c += 1) row[c]! -= factor * lead[c]!;
    }
  }

  const h = rows.map((row, i) => row[8]! / row[i]!);
  if (h.some((n) => !Number.isFinite(n))) return undefined;
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

export function project(h: Homography, x: number, y: number): Point {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

/** The corners in pixels of an image this size. */
export function toPixels(quad: Quad, width: number, height: number): Point[] {
  return quad.map((p) => ({ x: p.x * width, y: p.y * height }));
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * How big the flattened page comes out, in pixels.
 *
 * The longer of each pair of opposite edges, so the near end of a page shot at
 * an angle keeps its detail rather than being squeezed to match the far end.
 * Scaled down, keeping the shape, when that would pass `maxPixels`.
 */
export function flatSize(
  corners: readonly Point[],
  maxPixels: number,
): { width: number; height: number; scale: number } {
  const [tl, tr, br, bl] = corners as [Point, Point, Point, Point];
  const width = Math.max(distance(tl, tr), distance(bl, br), 1);
  const height = Math.max(distance(tl, bl), distance(tr, br), 1);
  const scale = width * height > maxPixels ? Math.sqrt(maxPixels / (width * height)) : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

/**
 * Flattens the part of `source` inside the four corners into a rectangle.
 *
 * Each output pixel is traced back through the transform to the photo and read
 * with bilinear interpolation. Along a row both halves of the projection change
 * by a fixed step, so the inner loop is additions and one division per pixel.
 */
export function warp(
  source: Raster,
  corners: readonly Point[],
  width: number,
  height: number,
): Raster {
  const target: Point[] = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  // Output to photo: the direction each pixel is looked up in.
  const h = homography(target, corners);
  if (!h) throw new Error('The four corners do not make a page.');

  const out = new Uint8ClampedArray(width * height * 4);
  const src = source.data;
  const sw = source.width;
  const sh = source.height;
  const maxX = sw - 1;
  const maxY = sh - 1;

  for (let y = 0; y < height; y += 1) {
    const cy = y + 0.5;
    let nx = h[0] * 0.5 + h[1] * cy + h[2];
    let ny = h[3] * 0.5 + h[4] * cy + h[5];
    let nw = h[6] * 0.5 + h[7] * cy + h[8];
    let o = y * width * 4;

    for (let x = 0; x < width; x += 1) {
      // Pixel centres sit at .5, so shift back before splitting into a cell.
      let sx = nx / nw - 0.5;
      let sy = ny / nw - 0.5;
      if (sx < 0) sx = 0;
      else if (sx > maxX) sx = maxX;
      if (sy < 0) sy = 0;
      else if (sy > maxY) sy = maxY;

      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const fx = sx - x0;
      const fy = sy - y0;
      const a = (y0 * sw + x0) * 4;
      const b = (y0 * sw + x1) * 4;
      const c = (y1 * sw + x0) * 4;
      const d = (y1 * sw + x1) * 4;

      for (let k = 0; k < 4; k += 1) {
        const top = src[a + k]! + (src[b + k]! - src[a + k]!) * fx;
        const bottom = src[c + k]! + (src[d + k]! - src[c + k]!) * fx;
        out[o + k] = top + (bottom - top) * fy;
      }

      o += 4;
      nx += h[0];
      ny += h[3];
      nw += h[6];
    }
  }

  return { data: out, width, height };
}
