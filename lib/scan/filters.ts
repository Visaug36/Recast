import type { Raster, ScanFilter } from './types';

/**
 * The scanner's four looks, applied to the flattened page in place.
 *
 * - original: the photo's own colours.
 * - grayscale: brightness only.
 * - enhance: shadows lifted and contrast stretched, colours kept. For pages
 *   with colour on them, like highlighter or a diagram.
 * - document: black ink on white paper, for handwritten notes and exam sheets.
 *
 * Enhance and document both start by measuring how bright the paper is in each
 * part of the page. A shadow across a sheet makes its paper darker there, so
 * dividing by that measured level turns the paper white everywhere and leaves
 * the ink, which was darker than its own surroundings, standing out.
 */
export function applyFilter(raster: Raster, filter: ScanFilter): void {
  switch (filter) {
    case 'original':
      return;
    case 'grayscale':
      grayscale(raster);
      return;
    case 'enhance':
      enhance(raster);
      return;
    case 'document':
      document(raster);
      return;
  }
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function grayscale({ data }: Raster) {
  for (let i = 0; i < data.length; i += 4) {
    const y = luma(data[i]!, data[i + 1]!, data[i + 2]!);
    data[i] = y;
    data[i + 1] = y;
    data[i + 2] = y;
  }
}

/** Where black starts to turn into white, as a share of the paper's level. */
export const INK_BELOW = 0.7;
export const PAPER_ABOVE = 0.86;

function document(raster: Raster) {
  const { data, width } = raster;
  const paper = paperLevel(raster);
  const span = PAPER_ABOVE - INK_BELOW;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const level = paper(p % width, (p / width) | 0);
    const ratio = luma(data[i]!, data[i + 1]!, data[i + 2]!) / level;
    // A short ramp rather than a hard cut keeps the edges of strokes smooth.
    const value =
      ratio <= INK_BELOW
        ? 0
        : ratio >= PAPER_ABOVE
          ? 255
          : ((ratio - INK_BELOW) / span) * 255;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
}

function enhance(raster: Raster) {
  const { data, width } = raster;
  const paper = paperLevel(raster);

  const histogram = new Uint32Array(256);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const scale = 255 / paper(p % width, (p / width) | 0);
    data[i] = data[i]! * scale;
    data[i + 1] = data[i + 1]! * scale;
    data[i + 2] = data[i + 2]! * scale;
    const bin = Math.min(255, Math.round(luma(data[i]!, data[i + 1]!, data[i + 2]!)));
    histogram[bin] = histogram[bin]! + 1;
  }

  const pixels = data.length / 4;
  const low = percentile(histogram, pixels, 0.01);
  const high = Math.max(percentile(histogram, pixels, 0.995), low + 1);
  // A page with nearly nothing on it has no range worth stretching.
  if (high - low < 32) return;

  const curve = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v += 1) {
    const stretched = Math.max(0, Math.min(1, (v - low) / (high - low)));
    // Slightly deeper midtones, so pencil and faded ink read as written.
    curve[v] = 255 * stretched ** 1.2;
  }
  for (let i = 0; i < data.length; i += 4) {
    data[i] = curve[data[i]!]!;
    data[i + 1] = curve[data[i + 1]!]!;
    data[i + 2] = curve[data[i + 2]!]!;
  }
}

function percentile(histogram: Uint32Array, total: number, share: number) {
  const target = total * share;
  let seen = 0;
  for (let v = 0; v < 256; v += 1) {
    seen += histogram[v]!;
    if (seen >= target) return v;
  }
  return 255;
}

/** Cells per long side when measuring the paper. Small enough to follow a shadow's edge. */
export const PAPER_CELLS = 48;

/** The darkest the paper is assumed to be, so a black margin is not divided by nearly nothing. */
const PAPER_FLOOR = 24;

/**
 * How bright the paper is around each pixel.
 *
 * The page is cut into cells and each cell's paper level is the 90th
 * percentile of its brightness: writing covers far less than a tenth of almost
 * any patch of a page, so that percentile lands on paper, not ink. The grid is
 * then spread a cell further each way and smoothed, and read back with
 * bilinear interpolation, so the level drifts across the page as light does
 * rather than stepping from cell to cell.
 */
export function paperLevel(raster: Raster): (x: number, y: number) => number {
  const { data, width, height } = raster;
  const cell = Math.max(8, Math.round(Math.max(width, height) / PAPER_CELLS));
  const gw = Math.ceil(width / cell);
  const gh = Math.ceil(height / cell);
  const grid = new Float32Array(gw * gh);
  const BINS = 64;
  const histograms = new Uint32Array(gw * BINS);

  for (let gy = 0; gy < gh; gy += 1) {
    histograms.fill(0);
    const y1 = Math.min(height, (gy + 1) * cell);
    for (let y = gy * cell; y < y1; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        const bin = Math.min(
          BINS - 1,
          (luma(data[i]!, data[i + 1]!, data[i + 2]!) * BINS) >> 8,
        );
        const at = ((x / cell) | 0) * BINS + bin;
        histograms[at] = histograms[at]! + 1;
      }
    }
    for (let gx = 0; gx < gw; gx += 1) {
      const count = (Math.min(width, (gx + 1) * cell) - gx * cell) * (y1 - gy * cell);
      let seen = 0;
      let bin = 0;
      for (; bin < BINS; bin += 1) {
        seen += histograms[gx * BINS + bin]!;
        if (seen >= count * 0.9) break;
      }
      grid[gy * gw + gx] = ((bin + 0.5) * 256) / BINS;
    }
  }

  const spread = new Float32Array(grid.length);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      let most = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const yy = gy + dy;
          const xx = gx + dx;
          if (yy < 0 || yy >= gh || xx < 0 || xx >= gw) continue;
          most = Math.max(most, grid[yy * gw + xx]!);
        }
      }
      spread[gy * gw + gx] = most;
    }
  }
  smooth(spread, gw, gh);
  smooth(spread, gw, gh);

  return (x, y) => {
    const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) / cell - 0.5));
    const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) / cell - 0.5));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = Math.min(gw - 1, x0 + 1);
    const y1 = Math.min(gh - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const top = spread[y0 * gw + x0]! * (1 - tx) + spread[y0 * gw + x1]! * tx;
    const bottom = spread[y1 * gw + x0]! * (1 - tx) + spread[y1 * gw + x1]! * tx;
    return Math.max(PAPER_FLOOR, top * (1 - ty) + bottom * ty);
  };
}

/** A three-by-three average, edges using what they have. */
function smooth(values: Float32Array, width: number, height: number) {
  const copy = values.slice();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || yy >= height || xx < 0 || xx >= width) continue;
          sum += copy[yy * width + xx]!;
          n += 1;
        }
      }
      values[y * width + x] = sum / n;
    }
  }
}
