/**
 * The Images workspace's batch tools: convert, resize, compress, crop and turn.
 *
 * Everything here is arithmetic and byte-reading, so it runs and is tested
 * without a canvas. The drawing is in `edit.ts`, in the worker.
 *
 * Images still sit outside the converter registry. The registry routes one file
 * to one file with nothing to choose; every one of these tools has settings
 * (a quality, a size, a crop), so they are tools with their own screen, the way
 * the PDF tools are.
 */

import type { Warning } from '@/lib/registry/types';
import type { ImageKind, PageEdit } from './types';

/**
 * What Recast can write. GIF only as the same kind as a GIF it was given. HEIC
 * and AVIF are read where the browser reads them, never written.
 */
export type OutputKind = 'jpg' | 'png' | 'webp' | 'gif';

/** `same` keeps the file's own kind, except HEIC and AVIF, which become JPEG. */
export type Target = 'same' | OutputKind;

export type ImageToolSlug = 'convert' | 'resize' | 'compress' | 'crop' | 'rotate';

export const OUTPUT_LABEL: Record<OutputKind, string> = {
  jpg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  gif: 'GIF',
};

export const OUTPUT_MIME: Record<OutputKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

/** Pixels, never percent of something the person cannot see. */
export type Resize =
  | { mode: 'percent'; percent: number }
  /** The largest size that fits in the box, keeping the shape. Either side may be open. */
  | { mode: 'fit'; width?: number; height?: number }
  /** Exactly this size. The picture is stretched if its shape differs. */
  | { mode: 'exact'; width: number; height: number };

/** One image, and what to do to it. */
export interface ImageEditRequest {
  file: File;
  kind: ImageKind;
  target: Target;
  /** 0.1 to 1, for JPEG and WebP. PNG is lossless and ignores it. */
  quality: number;
  resize?: Resize;
  /** Never make a picture bigger than it is. On unless the person turns it off. */
  noEnlarge?: boolean;
  /** Turns, flips and crop, in the shape Images to PDF already uses. */
  edit?: PageEdit;
  /**
   * Compress: when the new file is not smaller and nothing else changed, hand
   * back the original rather than a bigger copy of it.
   */
  keepSmaller?: boolean;
  /**
   * The most pixels to write, from what this browser can spare. The page works
   * it out with `pixelLimit`; without it, the canvas limit is the only one.
   */
  maxPixels?: number;
  /**
   * The picture already decoded, for a damaged file the worker could not read
   * but the page's own image decoder could, at least in part.
   */
  pixels?: ImageBitmap;
}

export interface ImageEditResult {
  blob: Blob;
  filename: string;
  kind: OutputKind;
  width: number;
  height: number;
  before: number;
  after: number;
  /** True when the original bytes came back unchanged. */
  untouched: boolean;
  warnings: Warning[];
}

/**
 * The largest canvas Chrome, Edge and desktop Safari draw: 16384 × 16384.
 * Firefox allows more and older iPhones less; the worker tries the size and
 * steps down when the browser cannot hold it.
 */
export const CANVAS_MAX_AREA = 268_435_456;

/** The longest side any browser's canvas takes, and so the longest a typed size may ask for. */
export const MAX_SIDE = 32_767;

/**
 * The largest picture file the image tools take. The file itself is only read
 * by the decoder; the pixels are what fill memory, and the size of those is
 * checked on its own.
 */
export const IMAGE_MAX_BYTES = 1024 * 1024 * 1024;

/** Never let the memory estimate shrink a picture below this. */
const MIN_LIMIT = 4_000_000;

/**
 * The most pixels to write, from the memory this browser looks able to spare.
 *
 * The decoded picture stays while it is drawn onto the canvas, and encoding
 * holds a second copy of the canvas: four bytes a pixel for each.
 */
export function pixelLimit(sourcePixels: number, budget: number): number {
  const room = Math.floor((budget / 4 - sourcePixels) / 2);
  return Math.max(MIN_LIMIT, Math.min(CANVAS_MAX_AREA, room));
}

/** What a file becomes when the target is `same`. */
export function outputKind(source: ImageKind, target: Target): OutputKind {
  if (target !== 'same') return target;
  return source === 'heic' || source === 'avif' ? 'jpg' : source;
}

/** `holiday.heic` as a JPEG is `holiday.jpg`. */
export function outputName(name: string, kind: OutputKind): string {
  const dot = name.lastIndexOf('.');
  // A file called just ".jpg" has no stem; it must not become a hidden ".jpg.png".
  const stem = dot >= 0 ? name.slice(0, dot) : name;
  return `${stem || 'image'}.${kind}`;
}

export interface TargetSize {
  width: number;
  height: number;
  /** The size was held back to the input's, because it would have grown. */
  heldBack: boolean;
  /** The size was cut to the pixel limit, or a side to the longest a canvas takes. */
  capped: boolean;
  /** The picture's shape changed: an exact size with another shape. */
  stretched: boolean;
}

/**
 * The size a picture is written at, from its size after cropping and turning.
 *
 * Rounded to whole pixels and never below one. `noEnlarge` holds the result to
 * the input's own size, keeping the shape; `limit` then holds it to that many
 * pixels, and each side to the longest a canvas takes, keeping the shape too.
 */
export function targetSize(
  width: number,
  height: number,
  resize: Resize | undefined,
  noEnlarge = true,
  limit = CANVAS_MAX_AREA,
): TargetSize {
  let w = width;
  let h = height;
  let stretched = false;

  if (resize?.mode === 'percent') {
    const f = Math.max(0, resize.percent) / 100;
    w = width * f;
    h = height * f;
  } else if (resize?.mode === 'fit') {
    const fw = resize.width ? resize.width / width : Infinity;
    const fh = resize.height ? resize.height / height : Infinity;
    const f = Math.min(fw, fh);
    if (Number.isFinite(f)) {
      w = width * f;
      h = height * f;
    }
  } else if (resize?.mode === 'exact') {
    w = resize.width;
    h = resize.height;
    stretched = Math.abs(w / h - width / height) > 0.01;
  }

  let heldBack = false;
  if (noEnlarge && (w > width + 0.5 || h > height + 0.5)) {
    heldBack = true;
    if (stretched) {
      // Each side at most its own size; the stretch stays.
      w = Math.min(w, width);
      h = Math.min(h, height);
    } else {
      w = width;
      h = height;
    }
  }

  let capped = false;
  const longest = Math.max(w, h);
  if (longest > MAX_SIDE) {
    w *= MAX_SIDE / longest;
    h *= MAX_SIDE / longest;
    capped = true;
  }
  if (w * h > limit) {
    const f = Math.sqrt(limit / (w * h));
    w *= f;
    h *= f;
    capped = true;
  }

  let outW = Math.min(MAX_SIDE, Math.max(1, Math.round(w)));
  let outH = Math.min(MAX_SIDE, Math.max(1, Math.round(h)));
  // Rounding both sides up can pass the limit by a row; take it off the longer side.
  while (outW * outH > limit && outW * outH > 1) {
    if (outW >= outH) outW -= 1;
    else outH -= 1;
  }

  return {
    width: outW,
    height: outH,
    heldBack,
    capped,
    stretched,
  };
}

/** Half the pixels, keeping the shape: the next size to try when a canvas fails. */
export function halved(width: number, height: number): { width: number; height: number } {
  return {
    width: Math.max(1, Math.floor(width * Math.SQRT1_2)),
    height: Math.max(1, Math.floor(height * Math.SQRT1_2)),
  };
}

/**
 * A typed size, read leniently: "1200", " 1200 px", "1200.4" rounded, and the
 * same in Arabic or Persian digits, which a phone set to Arabic types, with
 * either decimal mark. Undefined for anything else.
 */
export function readSide(text: string): number | undefined {
  const western = text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code - (code >= 0x06f0 ? 0x06f0 : 0x0660));
  });
  const match = /^\s*(\d{1,5}(?:[.,\u066b]\d+)?)\s*(px)?\s*$/i.exec(western);
  if (!match) return undefined;
  const value = Math.round(Number(match[1]!.replace(/[,\u066b]/, '.')));
  return value >= 1 && value <= MAX_SIDE ? value : undefined;
}

/**
 * True when a picture looks animated from its first bytes: an animated WebP or
 * PNG, or a GIF with a second frame in its head. The worker's frame decoder has
 * the final word; this is for when there is none, or for writing a JPEG.
 */
export function isAnimated(kind: ImageKind, head: Uint8Array): boolean {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...head.subarray(from, to));

  if (kind === 'webp') {
    // An extended WebP: `VP8X` first, with the animation bit in its flags.
    return ascii(12, 16) === 'VP8X' && ((head[20] ?? 0) & 0x02) !== 0;
  }
  if (kind === 'gif') return gifFrames(head) > 1;
  if (kind === 'png') {
    // APNG puts an `acTL` chunk before the first `IDAT`.
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let offset = 8;
    while (offset + 8 <= head.byteLength) {
      const length = view.getUint32(offset);
      const type = ascii(offset + 4, offset + 8);
      if (type === 'acTL') return true;
      if (type === 'IDAT' || type === 'IEND') return false;
      offset += 12 + length;
    }
  }
  return false;
}

/** How many frames a GIF's head shows, counting its image blocks. */
export function gifFrames(head: Uint8Array): number {
  if (head.length < 13) return 0;
  let at = 13;
  // A global colour table follows the screen descriptor when its flag is set.
  if (head[10]! & 0x80) at += 3 << ((head[10]! & 7) + 1);
  let frames = 0;
  const skipBlocks = () => {
    while (at < head.length && head[at]! !== 0) at += head[at]! + 1;
    at += 1;
  };
  while (at < head.length) {
    const marker = head[at]!;
    if (marker === 0x2c) {
      frames++;
      if (frames > 1) return frames;
      const flags = head[at + 9] ?? 0;
      at += 10;
      if (flags & 0x80) at += 3 << ((flags & 7) + 1);
      at += 1; // LZW minimum code size
      skipBlocks();
    } else if (marker === 0x21) {
      at += 2;
      skipBlocks();
    } else {
      break;
    }
  }
  return frames;
}

/** True when a JPEG carries an EXIF block: camera details, maybe a location. */
export function hasExif(head: Uint8Array): boolean {
  if (head[0] !== 0xff || head[1] !== 0xd8) return false;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  let offset = 2;
  while (offset + 10 <= head.byteLength) {
    if (view.getUint8(offset) !== 0xff) return false;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda) return false;
    if (marker === 0xe1) {
      const tag = String.fromCharCode(...head.subarray(offset + 4, offset + 8));
      if (tag === 'Exif') return true;
    }
    offset += 2 + view.getUint16(offset + 2);
  }
  return false;
}

/** How much smaller, as a whole percent, or undefined when it is not smaller. */
export function saving(before: number, after: number): number | undefined {
  if (before <= 0 || after >= before) return undefined;
  return Math.round((1 - after / before) * 100);
}
