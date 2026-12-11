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

/** What Recast can write. HEIC is read where the browser reads it, never written. */
export type OutputKind = 'jpg' | 'png' | 'webp';

/** `same` keeps the file's own kind, except HEIC, which becomes JPEG. */
export type Target = 'same' | OutputKind;

export type ImageToolSlug = 'convert' | 'resize' | 'compress' | 'crop' | 'rotate';

export const OUTPUT_LABEL: Record<OutputKind, string> = {
  jpg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
};

export const OUTPUT_MIME: Record<OutputKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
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

/** The most pixels Recast writes, as Images to PDF: a 6000 × 4000 photo. */
export const MAX_OUTPUT_PIXELS = 25_000_000;

/** The longest side a typed size may ask for. */
export const MAX_SIDE = 16_384;

/** What a file becomes when the target is `same`. */
export function outputKind(source: ImageKind, target: Target): OutputKind {
  if (target !== 'same') return target;
  return source === 'heic' ? 'jpg' : source;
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
  /** The size was cut to the pixel limit. */
  capped: boolean;
  /** The picture's shape changed: an exact size with another shape. */
  stretched: boolean;
}

/**
 * The size a picture is written at, from its size after cropping and turning.
 *
 * Rounded to whole pixels and never below one. `noEnlarge` holds the result to
 * the input's own size, keeping the shape; the pixel limit then holds it to
 * 25 megapixels, keeping the shape too.
 */
export function targetSize(
  width: number,
  height: number,
  resize: Resize | undefined,
  noEnlarge = true,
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
  if (w * h > MAX_OUTPUT_PIXELS) {
    const f = Math.sqrt(MAX_OUTPUT_PIXELS / (w * h));
    w *= f;
    h *= f;
    capped = true;
  }

  let outW = Math.max(1, Math.round(w));
  let outH = Math.max(1, Math.round(h));
  // Rounding both sides up can pass the limit by a row; take it off the longer side.
  while (outW * outH > MAX_OUTPUT_PIXELS) {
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

/**
 * A typed size, read leniently: "1200", " 1200 px", and the same in Arabic or
 * Persian digits, which a phone set to Arabic types. Undefined for anything else.
 */
export function readSide(text: string): number | undefined {
  const western = text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code - (code >= 0x06f0 ? 0x06f0 : 0x0660));
  });
  const match = /^\s*(\d{1,5})\s*(px)?\s*$/i.exec(western);
  if (!match) return undefined;
  const value = Number(match[1]);
  return value >= 1 && value <= MAX_SIDE ? value : undefined;
}

/**
 * True when a picture has more than one frame: an animated WebP or PNG.
 * Recast writes the first frame only, and says so.
 */
export function isAnimated(kind: ImageKind, head: Uint8Array): boolean {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...head.subarray(from, to));

  if (kind === 'webp') {
    // An extended WebP: `VP8X` first, with the animation bit in its flags.
    return ascii(12, 16) === 'VP8X' && ((head[20] ?? 0) & 0x02) !== 0;
  }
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
