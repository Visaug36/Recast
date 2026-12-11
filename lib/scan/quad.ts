import type { Point, Quad } from './types';

/**
 * True when the four corners, in order, make a convex shape going clockwise
 * on screen. Anything else — a corner dragged across the page, a bow tie —
 * has no sensible flattening, so the screen refuses the move instead.
 */
export function isConvex(quad: Quad): boolean {
  for (let i = 0; i < 4; i += 1) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const c = quad[(i + 2) % 4]!;
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    // A little more than zero, so no three corners sit nearly in a line.
    if (turn <= 1e-4) return false;
  }
  return true;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Moves one corner, kept inside the photo. Returns the old corners if the move would fold the page. */
export function moveCorner(quad: Quad, index: number, to: Point): Quad {
  const next = quad.map((p, i) =>
    i === index ? { x: clamp01(to.x), y: clamp01(to.y) } : p,
  ) as unknown as Quad;
  return isConvex(next) ? next : quad;
}

/** The whole photo, corner to corner. */
export const WHOLE: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const CORNER_NAMES = [
  'Top left',
  'Top right',
  'Bottom right',
  'Bottom left',
] as const;
