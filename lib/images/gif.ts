/**
 * A GIF writer: still pictures and animations, in Recast's own MIT code.
 *
 * GIF holds at most 256 colours a frame. A frame that already has 256 or fewer
 * (most GIFs do) keeps them exactly; any other is cut to 256 by median cut on a
 * 15-bit histogram, which keeps the colours a picture uses most. Pixels less
 * than half opaque become GIF's one see-through colour.
 */

export interface GifFrame {
  /** RGBA, four bytes a pixel, `width * height * 4` long. */
  rgba: Uint8ClampedArray;
  /** How long the frame shows, in milliseconds. */
  delay: number;
}

export interface GifOptions {
  width: number;
  height: number;
  /** 0 plays forever; any other number is how many times it plays. Undefined: once, no loop block. */
  loops?: number;
}

/** Writes frames into one GIF file, in memory, as they come. */
export class GifWriter {
  private readonly parts: Uint8Array[] = [];
  private readonly out = new ByteSink();

  constructor(private readonly options: GifOptions) {
    const { width, height, loops } = options;
    const o = this.out;
    o.text('GIF89a');
    o.u16(width);
    o.u16(height);
    // No global colour table: each frame carries its own.
    o.byte(0x70);
    o.byte(0);
    o.byte(0);
    if (loops !== undefined) {
      o.byte(0x21);
      o.byte(0xff);
      o.byte(11);
      o.text('NETSCAPE2.0');
      o.byte(3);
      o.byte(1);
      o.u16(Math.max(0, Math.min(0xffff, loops)));
      o.byte(0);
    }
    this.flush();
  }

  add(frame: GifFrame): void {
    const { width, height } = this.options;
    const { palette, indexes, transparent } = toIndexed(frame.rgba, width * height);
    const o = this.out;

    // Graphic control: every frame is whole, so a see-through frame clears what
    // was under it rather than showing the last frame through its holes.
    o.byte(0x21);
    o.byte(0xf9);
    o.byte(4);
    o.byte(((transparent >= 0 ? 2 : 1) << 2) | (transparent >= 0 ? 1 : 0));
    o.u16(Math.max(0, Math.min(0xffff, Math.round(frame.delay / 10))));
    o.byte(transparent >= 0 ? transparent : 0);
    o.byte(0);

    // Image descriptor with a local colour table of 2^bits entries.
    const bits = Math.max(1, Math.ceil(Math.log2(Math.max(2, palette.length / 3))));
    o.byte(0x2c);
    o.u16(0);
    o.u16(0);
    o.u16(width);
    o.u16(height);
    o.byte(0x80 | (bits - 1));
    for (let i = 0; i < 3 << bits; i++) o.byte(palette[i] ?? 0);

    const minCode = Math.max(2, bits);
    o.byte(minCode);
    const data = lzw(indexes, minCode);
    for (let i = 0; i < data.length; i += 255) {
      const block = data.subarray(i, i + 255);
      o.byte(block.length);
      o.bytes(block);
    }
    o.byte(0);
    this.flush();
  }

  finish(): Blob {
    this.out.byte(0x3b);
    this.flush();
    return new Blob(this.parts as BlobPart[], { type: 'image/gif' });
  }

  private flush() {
    this.parts.push(this.out.take());
  }
}

/** A palette of at most 256 RGB triples, and each pixel's place in it. */
export function toIndexed(
  rgba: Uint8ClampedArray,
  pixels: number,
): { palette: number[]; indexes: Uint8Array; transparent: number } {
  const indexes = new Uint8Array(pixels);
  let seeThrough = false;
  for (let p = 0; p < pixels; p++) {
    if (rgba[p * 4 + 3]! < 128) {
      seeThrough = true;
      break;
    }
  }
  const room = seeThrough ? 255 : 256;

  // Exact colours first: most GIFs, and flat graphics, fit.
  const exact = new Map<number, number>();
  let fits = true;
  for (let p = 0; p < pixels && fits; p++) {
    const i = p * 4;
    if (rgba[i + 3]! < 128) continue;
    const key = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!;
    if (!exact.has(key)) {
      if (exact.size >= room) fits = false;
      else exact.set(key, exact.size);
    }
  }

  const palette: number[] = [];
  let transparent = -1;
  if (fits) {
    for (const key of exact.keys())
      palette.push(key >> 16, (key >> 8) & 0xff, key & 0xff);
    if (seeThrough) {
      transparent = exact.size;
      palette.push(0, 0, 0);
    }
    for (let p = 0; p < pixels; p++) {
      const i = p * 4;
      indexes[p] =
        rgba[i + 3]! < 128
          ? transparent
          : exact.get((rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!)!;
    }
    return { palette, indexes, transparent };
  }

  const colours = medianCut(rgba, pixels, room);
  for (const c of colours) palette.push(c[0], c[1], c[2]);
  if (seeThrough) {
    transparent = colours.length;
    palette.push(0, 0, 0);
  }
  // Nearest palette colour, remembered per 15-bit colour.
  const memo = new Int16Array(32768).fill(-1);
  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    if (rgba[i + 3]! < 128) {
      indexes[p] = transparent;
      continue;
    }
    const key =
      ((rgba[i]! >> 3) << 10) | ((rgba[i + 1]! >> 3) << 5) | (rgba[i + 2]! >> 3);
    let best = memo[key]!;
    if (best < 0) {
      const r = rgba[i]!;
      const g = rgba[i + 1]!;
      const b = rgba[i + 2]!;
      let bestDistance = Infinity;
      for (let c = 0; c < colours.length; c++) {
        const [cr, cg, cb] = colours[c]!;
        const d = (r - cr) ** 2 * 2 + (g - cg) ** 2 * 4 + (b - cb) ** 2 * 3;
        if (d < bestDistance) {
          bestDistance = d;
          best = c;
        }
      }
      memo[key] = best;
    }
    indexes[p] = best;
  }
  return { palette, indexes, transparent };
}

type Rgb = [number, number, number];

/** Median cut over a 15-bit histogram: up to `count` colours, weighted by use. */
export function medianCut(rgba: Uint8ClampedArray, pixels: number, count: number): Rgb[] {
  const histogram = new Uint32Array(32768);
  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    if (rgba[i + 3]! < 128) continue;
    histogram[
      ((rgba[i]! >> 3) << 10) | ((rgba[i + 1]! >> 3) << 5) | (rgba[i + 2]! >> 3)
    ]!++;
  }
  const used: number[] = [];
  for (let k = 0; k < 32768; k++) if (histogram[k]) used.push(k);
  if (used.length === 0) return [[0, 0, 0]];

  const channel = (k: number, c: number) => (k >> (10 - c * 5)) & 31;
  let boxes: number[][] = [used];
  // Each box's pixel count, kept beside it rather than summed again on every
  // split: 255 splits of a frame's every box was millions of additions a frame.
  let weights: number[] = [used.reduce((sum, k) => sum + histogram[k]!, 0)];
  while (boxes.length < count) {
    // Split the box with the most pixels that can still be split.
    let pick = -1;
    let most = 0;
    for (let b = 0; b < boxes.length; b++) {
      if (boxes[b]!.length < 2) continue;
      const weight = weights[b]!;
      if (weight > most) {
        most = weight;
        pick = b;
      }
    }
    if (pick < 0) break;
    const box = boxes[pick]!;
    let widest = 0;
    let span = -1;
    for (let c = 0; c < 3; c++) {
      let lo = 31;
      let hi = 0;
      for (const k of box) {
        const v = channel(k, c);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > span) {
        span = hi - lo;
        widest = c;
      }
    }
    box.sort((a, b) => channel(a, widest) - channel(b, widest));
    const total = weights[pick]!;
    const half = total / 2;
    let cut = 0;
    for (let seen = 0; cut < box.length - 1; cut++) {
      seen += histogram[box[cut]!]!;
      if (seen >= half) break;
    }
    // Both halves must keep a colour. When the heaviest colour sorts last, the
    // count above runs to the end, and a split with an empty side would be
    // picked again and again, for ever.
    cut = Math.min(cut, box.length - 2);
    const left = box.slice(0, cut + 1);
    const right = box.slice(cut + 1);
    let leftWeight = 0;
    for (const k of left) leftWeight += histogram[k]!;
    boxes = [...boxes.slice(0, pick), left, right, ...boxes.slice(pick + 1)];
    weights = [
      ...weights.slice(0, pick),
      leftWeight,
      total - leftWeight,
      ...weights.slice(pick + 1),
    ];
  }

  return boxes.map((box) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (const k of box) {
      const w = histogram[k]!;
      r += (channel(k, 0) * 8 + 4) * w;
      g += (channel(k, 1) * 8 + 4) * w;
      b += (channel(k, 2) * 8 + 4) * w;
      n += w;
    }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });
}

/** GIF's variable-length LZW, least significant bit first. */
export function lzw(indexes: Uint8Array, minCode: number): Uint8Array {
  const clear = 1 << minCode;
  const end = clear + 1;
  const out = new ByteSink();
  let accumulator = 0;
  let bits = 0;
  let size = minCode + 1;
  const emit = (code: number) => {
    accumulator |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.byte(accumulator & 0xff);
      accumulator >>>= 8;
      bits -= 8;
    }
  };

  // The dictionary maps (prefix code << 8 | next index) to a code.
  let table = new Map<number, number>();
  let next = end + 1;
  emit(clear);
  if (indexes.length === 0) {
    emit(end);
    if (bits > 0) out.byte(accumulator & 0xff);
    return out.take();
  }
  let prefix = indexes[0]!;
  for (let i = 1; i < indexes.length; i++) {
    const k = indexes[i]!;
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      table = new Map();
      next = end + 1;
      size = minCode + 1;
    } else {
      table.set(key, next);
      // The decoder widens its codes one step later than the encoder adds them.
      if (next === 1 << size && size < 12) size++;
      next++;
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bits > 0) out.byte(accumulator & 0xff);
  return out.take();
}

/** A growing byte buffer. */
class ByteSink {
  private buffer = new Uint8Array(1024);
  private length = 0;

  private room(n: number) {
    if (this.length + n <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.length + n) size *= 2;
    const bigger = new Uint8Array(size);
    bigger.set(this.buffer.subarray(0, this.length));
    this.buffer = bigger;
  }

  byte(value: number) {
    this.room(1);
    this.buffer[this.length++] = value & 0xff;
  }

  u16(value: number) {
    this.byte(value & 0xff);
    this.byte(value >> 8);
  }

  text(value: string) {
    for (let i = 0; i < value.length; i++) this.byte(value.charCodeAt(i));
  }

  bytes(value: Uint8Array) {
    this.room(value.length);
    this.buffer.set(value, this.length);
    this.length += value.length;
  }

  take(): Uint8Array {
    const out = this.buffer.slice(0, this.length);
    this.length = 0;
    return out;
  }
}
