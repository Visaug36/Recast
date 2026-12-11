import type { Point, Quad, Raster } from './types';

/** Detection works on a copy this many pixels on its long side. Edges survive it; noise does not. */
export const DETECT_SIZE = 256;

/**
 * Finds the sheet of paper in a photo, or says it could not.
 *
 * Paper is brighter than what it lies on, so: shrink and blur the photo, split
 * light from dark at Otsu's threshold, take the largest light region, wrap it
 * in its convex hull, and pare the hull down to the four corners that keep the
 * most of its area. The answer is checked before it is trusted: the split has
 * to be clear, the region big enough to be a page, and the four corners have to
 * cover it closely. A desk that is as light as the paper fails the first check,
 * and the screen then asks the person to place the corners instead of guessing.
 *
 * Written out by hand rather than with OpenCV.js, whose WebAssembly build is
 * several megabytes to download for a job this size. See DECISIONS.md.
 */
export function findPage(source: Raster): Quad | undefined {
  const { gray, width, height } = shrinkToGray(source, DETECT_SIZE);
  if (width < 8 || height < 8) return undefined;
  blur(gray, width, height, 1);
  blur(gray, width, height, 1);

  const { threshold, separation, contrast } = otsu(gray);
  // Plain noise splits at about 0.64 of its variance; a page on a desk at well
  // over 0.8. Below these the photo has no clear light-against-dark split.
  if (separation < MIN_SEPARATION || contrast < MIN_CONTRAST) return undefined;

  const region = largestRegion(gray, width, height, threshold);
  if (!region || region.solidArea < 0.1 * width * height) return undefined;

  const hull = convexHull(region.outline);
  if (hull.length < 4) return undefined;
  const corners = refineCorners(orderCorners(fourCorners(hull)), region.outline);
  const area = polygonArea(corners);
  // A page is a quadrilateral; a blob or a shadow is not.
  if (area <= 0 || region.solidArea / area < 0.85) return undefined;

  return corners.map((p) => ({
    x: clamp01(p.x / width),
    y: clamp01(p.y / height),
  })) as unknown as Quad;
}

/** How much of the variance Otsu's split has to explain. */
export const MIN_SEPARATION = 0.72;
/** How far apart, in levels of 255, paper and desk have to be on average. */
export const MIN_CONTRAST = 24;

/** Average-pools the photo into a small greyscale copy. */
export function shrinkToGray(source: Raster, size: number) {
  const { data, width: sw, height: sh } = source;
  const factor = Math.max(1, Math.max(sw, sh) / size);
  const width = Math.max(1, Math.round(sw / factor));
  const height = Math.max(1, Math.round(sh / factor));
  const sums = new Float64Array(width * height);
  const counts = new Uint32Array(width * height);

  for (let y = 0; y < sh; y += 1) {
    const ty = Math.min(height - 1, Math.floor(y / factor)) * width;
    for (let x = 0; x < sw; x += 1) {
      const i = (y * sw + x) * 4;
      const t = ty + Math.min(width - 1, Math.floor(x / factor));
      sums[t] = sums[t]! + 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      counts[t] = counts[t]! + 1;
    }
  }

  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i += 1) gray[i] = sums[i]! / Math.max(1, counts[i]!);
  return { gray, width, height };
}

/** A box blur of the given radius, rows then columns, in place. */
export function blur(
  values: Float32Array,
  width: number,
  height: number,
  radius: number,
) {
  const line = new Float32Array(Math.max(width, height));
  const pass = (count: number, length: number, at: (i: number, j: number) => number) => {
    for (let i = 0; i < count; i += 1) {
      for (let j = 0; j < length; j += 1) line[j] = values[at(i, j)]!;
      let sum = 0;
      let n = 0;
      for (let j = 0; j < Math.min(radius, length); j += 1) {
        sum += line[j]!;
        n += 1;
      }
      for (let j = 0; j < length; j += 1) {
        const add = j + radius;
        const drop = j - radius - 1;
        if (add < length) {
          sum += line[add]!;
          n += 1;
        }
        if (drop >= 0) {
          sum -= line[drop]!;
          n -= 1;
        }
        values[at(i, j)] = sum / n;
      }
    }
  };
  pass(height, width, (row, col) => row * width + col);
  pass(width, height, (col, row) => row * width + col);
}

/**
 * Otsu's threshold, and how cleanly it splits: the variance between the two
 * classes as a share of all the variance, from 0 (no split) to 1 (two values).
 */
export function otsu(values: Float32Array): {
  threshold: number;
  separation: number;
  contrast: number;
} {
  const histogram = new Float64Array(256);
  for (const v of values) {
    const bin = Math.max(0, Math.min(255, Math.round(v)));
    histogram[bin] = histogram[bin]! + 1;
  }

  const total = values.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i += 1) sumAll += i * histogram[i]!;
  const mean = sumAll / total;
  let variance = 0;
  for (let i = 0; i < 256; i += 1) variance += histogram[i]! * (i - mean) ** 2;
  variance /= total;
  if (variance === 0) return { threshold: mean, separation: 0, contrast: 0 };

  let weightDark = 0;
  let sumDark = 0;
  let best = 0;
  let threshold = 0;
  let contrast = 0;
  for (let t = 0; t < 256; t += 1) {
    weightDark += histogram[t]!;
    if (weightDark === 0) continue;
    const weightLight = total - weightDark;
    if (weightLight === 0) break;
    sumDark += t * histogram[t]!;
    const meanDark = sumDark / weightDark;
    const meanLight = (sumAll - sumDark) / weightLight;
    const between =
      (weightDark / total) * (weightLight / total) * (meanDark - meanLight) ** 2;
    if (between > best) {
      best = between;
      threshold = t + 0.5;
      contrast = meanLight - meanDark;
    }
  }
  return { threshold, separation: best / variance, contrast };
}

/**
 * The largest connected light region, four-connected.
 *
 * Returned as its outline — each row's leftmost and rightmost pixel corners —
 * and its solid area, which counts every pixel between those two. Writing on
 * the page makes dark holes in the region; the solid area ignores them, so a
 * page full of notes measures as a page.
 */
export function largestRegion(
  values: Float32Array,
  width: number,
  height: number,
  threshold: number,
): { outline: Point[]; solidArea: number } | undefined {
  const labels = new Int32Array(width * height);
  const stack = new Int32Array(width * height);
  let bestLabel = 0;
  let bestSize = 0;
  let next = 0;

  for (let start = 0; start < labels.length; start += 1) {
    if (labels[start] !== 0 || values[start]! <= threshold) continue;
    next += 1;
    let size = 0;
    let top = 0;
    stack[top++] = start;
    labels[start] = next;
    while (top > 0) {
      const i = stack[--top]!;
      size += 1;
      const x = i % width;
      const neighbours = [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        i - width,
        i + width < labels.length ? i + width : -1,
      ];
      for (const n of neighbours) {
        if (n < 0 || labels[n] !== 0 || values[n]! <= threshold) continue;
        labels[n] = next;
        stack[top++] = n;
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestLabel = next;
    }
  }
  if (bestLabel === 0) return undefined;

  const outline: Point[] = [];
  let solidArea = 0;
  for (let y = 0; y < height; y += 1) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < width; x += 1) {
      if (labels[y * width + x] !== bestLabel) continue;
      if (left < 0) left = x;
      right = x;
    }
    if (left < 0) continue;
    solidArea += right - left + 1;
    outline.push({ x: left, y }, { x: left, y: y + 1 });
    outline.push({ x: right + 1, y }, { x: right + 1, y: y + 1 });
  }
  // Each column's top and bottom too, so a near-level edge is drawn as densely
  // as a near-upright one. The corner refinement fits lines through these.
  for (let x = 0; x < width; x += 1) {
    let topmost = -1;
    let bottom = -1;
    for (let y = 0; y < height; y += 1) {
      if (labels[y * width + x] !== bestLabel) continue;
      if (topmost < 0) topmost = y;
      bottom = y;
    }
    if (topmost < 0) continue;
    outline.push({ x, y: topmost }, { x: x + 1, y: topmost });
    outline.push({ x, y: bottom + 1 }, { x: x + 1, y: bottom + 1 });
  }
  return { outline, solidArea };
}

/** Andrew's monotone chain. Clockwise on screen, where y points down. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Pares a convex polygon down to four corners, each time dropping the corner
 * whose removal loses the least area (Visvalingam's method). On the hull of a
 * page the last four standing are the page's corners, at any angle.
 */
export function fourCorners(polygon: readonly Point[]): Point[] {
  const points = [...polygon];
  const triangle = (a: Point, b: Point, c: Point) =>
    Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;

  while (points.length > 4) {
    let drop = 0;
    let least = Infinity;
    for (let i = 0; i < points.length; i += 1) {
      const lost = triangle(
        points[(i - 1 + points.length) % points.length]!,
        points[i]!,
        points[(i + 1) % points.length]!,
      );
      if (lost < least) {
        least = lost;
        drop = i;
      }
    }
    points.splice(drop, 1);
  }
  return points;
}

/**
 * Sharpens four rough corners.
 *
 * Blurring rounds a page's corners, so the hull's surviving corners sit a
 * little inside the real ones. The page's sides stay straight, though: fit a
 * line through the outline points along the middle of each side, and where two
 * neighbouring lines cross is the corner. If a side has too few points to fit,
 * or two lines run parallel, the rough corners stand.
 */
export function refineCorners(
  rough: readonly Point[],
  outline: readonly Point[],
): Point[] {
  const lines: { point: Point; direction: Point }[] = [];
  for (let i = 0; i < 4; i += 1) {
    const a = rough[i]!;
    const b = rough[(i + 1) % 4]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 4) return [...rough];
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    const near = outline.filter((p) => {
      const along = (p.x - a.x) * ux + (p.y - a.y) * uy;
      const across = Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux);
      return (
        along > length * 0.15 &&
        along < length * 0.85 &&
        across < Math.max(3, length * 0.04)
      );
    });
    if (near.length < 6) return [...rough];
    lines.push(fitLine(near));
  }

  const corners: Point[] = [];
  for (let i = 0; i < 4; i += 1) {
    const crossing = intersect(lines[(i + 3) % 4]!, lines[i]!);
    // A refined corner that wandered far from its rough one is a bad fit.
    if (
      !crossing ||
      Math.hypot(crossing.x - rough[i]!.x, crossing.y - rough[i]!.y) > 12
    ) {
      return [...rough];
    }
    corners.push(crossing);
  }
  return corners;
}

/** Total least squares: the line through the points' centre along their main spread. */
function fitLine(points: readonly Point[]) {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (const p of points) {
    xx += (p.x - cx) ** 2;
    xy += (p.x - cx) * (p.y - cy);
    yy += (p.y - cy) ** 2;
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  return {
    point: { x: cx, y: cy },
    direction: { x: Math.cos(angle), y: Math.sin(angle) },
  };
}

function intersect(
  a: { point: Point; direction: Point },
  b: { point: Point; direction: Point },
): Point | undefined {
  const denominator = a.direction.x * b.direction.y - a.direction.y * b.direction.x;
  if (Math.abs(denominator) < 1e-6) return undefined;
  const t =
    ((b.point.x - a.point.x) * b.direction.y - (b.point.y - a.point.y) * b.direction.x) /
    denominator;
  return { x: a.point.x + t * a.direction.x, y: a.point.y + t * a.direction.y };
}

export function polygonArea(points: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/** Top left first, then clockwise on screen. */
export function orderCorners(points: readonly Point[]): Point[] {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const round = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  let first = 0;
  for (let i = 1; i < round.length; i += 1) {
    if (round[i]!.x + round[i]!.y < round[first]!.x + round[first]!.y) first = i;
  }
  return [...round.slice(first), ...round.slice(0, first)];
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
