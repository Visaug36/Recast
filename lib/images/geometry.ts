import type { PageEdit, QuarterTurn, Rect } from './types';

/**
 * The maths behind the crop screen, kept free of the DOM so the preview on the
 * page and the full-size render in the worker are the same function. What you
 * see in the editor is what lands in the PDF because there is one definition of
 * "the edited image", and it is here.
 */

/** The smallest crop, as a fraction of either side. Anything thinner is a slip. */
export const MIN_CROP = 0.05;

export const STRAIGHTEN_LIMIT = 45;

export function turnedSize(width: number, height: number, turns: QuarterTurn) {
  return turns % 2 === 1 ? { width: height, height: width } : { width, height };
}

/**
 * How much a straightened image is enlarged so its corners leave no gaps.
 *
 * Rotating a picture inside a frame of its own size exposes four triangles of
 * nothing. Scaling by this factor is the least zoom that covers the frame — the
 * same thing a phone's photo editor does when you drag its level.
 */
export function straightenScale(width: number, height: number, degrees: number): number {
  const a = (Math.abs(degrees) * Math.PI) / 180;
  if (a === 0) return 1;
  const ratio = Math.max(width / height, height / width);
  return Math.cos(a) + ratio * Math.sin(a);
}

/** A 2D affine transform, in canvas order: `[a, b, c, d, e, f]`. */
export type Matrix = [number, number, number, number, number, number];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const scale = (x: number, y: number): Matrix => [x, 0, 0, y, 0, 0];
const rotate = (degrees: number): Matrix => {
  const r = (degrees * Math.PI) / 180;
  // Snapping keeps a quarter turn exact, so a turned photo is not resampled.
  const round = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);
  const cos = round(Math.cos(r));
  const sin = round(Math.sin(r));
  return [cos, sin, -sin, cos, 0, 0];
};

export interface EditedFrame {
  /** Size of the turned image, which the crop is measured against. */
  width: number;
  height: number;
  /** Maps a pixel of the source image onto that frame. */
  matrix: Matrix;
}

/**
 * Where each pixel of the source lands once the edit is applied.
 *
 * Order, read from the source outwards: centre it, enlarge for the
 * straighten, rotate by the quarter turns plus the straighten, flip, and move
 * the centre to the middle of the frame. The flip comes after the rotation so
 * "flip horizontal" always means left-right as the picture is seen, whichever
 * way it has been turned.
 */
export function editedFrame(width: number, height: number, edit: PageEdit): EditedFrame {
  const frame = turnedSize(width, height, edit.turns);
  const s = straightenScale(frame.width, frame.height, edit.straighten);

  let m = translate(frame.width / 2, frame.height / 2);
  m = multiply(m, scale(edit.flipH ? -1 : 1, edit.flipV ? -1 : 1));
  m = multiply(m, rotate(edit.turns * 90 + edit.straighten));
  m = multiply(m, scale(s, s));
  m = multiply(m, translate(-width / 2, -height / 2));

  return { ...frame, matrix: m };
}

/** Applies a matrix to one point. Used by tests and by nothing at runtime. */
export function apply(m: Matrix, x: number, y: number) {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** The crop in whole pixels of a frame, never empty and never outside it. */
export function cropPixels(crop: Rect, width: number, height: number) {
  const x = Math.max(0, Math.min(width - 1, Math.round(crop.x * width)));
  const y = Math.max(0, Math.min(height - 1, Math.round(crop.y * height)));
  const w = Math.max(1, Math.min(width - x, Math.round(crop.w * width)));
  const h = Math.max(1, Math.min(height - y, Math.round(crop.h * height)));
  return { x, y, w, h };
}

/** True when an edit changes nothing, so the original bytes can be used as they are. */
export function isUntouched(edit: PageEdit): boolean {
  return (
    edit.turns === 0 &&
    !edit.flipH &&
    !edit.flipV &&
    edit.straighten === 0 &&
    edit.crop.x === 0 &&
    edit.crop.y === 0 &&
    edit.crop.w === 1 &&
    edit.crop.h === 1
  );
}

/* ---------------------------------------------------------------------------
   Crop presets and handles
   --------------------------------------------------------------------------- */

export type AspectId = 'free' | 'a4' | 'letter' | 'square' | '4:3' | '16:9';

export interface Aspect {
  id: AspectId;
  label: string;
  /** Long side over short side; `null` for free. */
  ratio: number | null;
}

export const ASPECTS: readonly Aspect[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'a4', label: 'A4', ratio: 297 / 210 },
  { id: 'letter', label: 'Letter', ratio: 11 / 8.5 },
  { id: 'square', label: 'Square', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

/**
 * A preset's width over height, turned to match the picture.
 *
 * "A4" on a landscape photo means landscape A4: nobody choosing a page shape
 * for a wide picture wants the tall one.
 */
export function orientedRatio(ratio: number, width: number, height: number): number {
  return width >= height ? ratio : 1 / ratio;
}

/** The largest centred crop with a given width-over-height, in pixels. */
export function fitAspect(ratio: number, width: number, height: number): Rect {
  const frame = width / height;
  if (frame > ratio) {
    const w = (ratio * height) / width;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = width / (ratio * height);
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Moves a crop, stopping at the edges of the picture. */
export function moveRect(rect: Rect, dx: number, dy: number): Rect {
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, 1 - rect.w),
    y: clamp(rect.y + dy, 0, 1 - rect.h),
  };
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * Drags one handle of a crop.
 *
 * `ratio` is width over height in pixels, or `null` for a free crop; `width`
 * and `height` are the frame's, needed because a pixel ratio is not a
 * fractional one. The opposite edge or corner stays where it is, and the crop
 * never leaves the picture or shrinks below `MIN_CROP`.
 */
export function resizeRect(
  rect: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  ratio: number | null,
  width = 1,
  height = 1,
): Rect {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.w;
  let bottom = rect.y + rect.h;

  if (handle.includes('w')) left = clamp(left + dx, 0, right - MIN_CROP);
  if (handle.includes('e')) right = clamp(right + dx, left + MIN_CROP, 1);
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - MIN_CROP);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + MIN_CROP, 1);

  if (ratio === null) return { x: left, y: top, w: right - left, h: bottom - top };

  // Fraction of height per fraction of width that keeps the pixel ratio.
  const k = width / (ratio * height);
  const horizontal = handle.includes('e') || handle.includes('w');
  const vertical = handle.includes('n') || handle.includes('s');

  let w = right - left;
  let h = bottom - top;
  if (horizontal) h = w * k;
  else if (vertical) w = h / k;

  // Where the crop is pinned: the opposite edge or corner, or the centre line
  // of an edge handle.
  const anchorX = handle.includes('w')
    ? rect.x + rect.w
    : handle.includes('e')
      ? rect.x
      : rect.x + rect.w / 2;
  const anchorY = handle.includes('n')
    ? rect.y + rect.h
    : handle.includes('s')
      ? rect.y
      : rect.y + rect.h / 2;

  const roomX = handle.includes('w')
    ? anchorX
    : handle.includes('e')
      ? 1 - anchorX
      : 2 * Math.min(anchorX, 1 - anchorX);
  const roomY = handle.includes('n')
    ? anchorY
    : handle.includes('s')
      ? 1 - anchorY
      : 2 * Math.min(anchorY, 1 - anchorY);

  const shrink = Math.min(1, roomX / w, roomY / h);
  w *= shrink;
  h *= shrink;
  if (w < MIN_CROP || h < MIN_CROP) return rect;

  const x = handle.includes('w')
    ? anchorX - w
    : handle.includes('e')
      ? anchorX
      : anchorX - w / 2;
  const y = handle.includes('n')
    ? anchorY - h
    : handle.includes('s')
      ? anchorY
      : anchorY - h / 2;
  return { x, y, w, h };
}
