import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFDocument,
  type PDFRef,
} from 'pdf-lib';
import type { ProgressFn, Warning } from '@/lib/registry/types';
import { note } from '@/lib/registry/shared';
import type { CompressLevel } from './types';

export const LEVELS: Record<CompressLevel, { maxSide: number; quality: number }> = {
  light: { maxSide: 2400, quality: 0.85 },
  balanced: { maxSide: 1600, quality: 0.72 },
  strong: { maxSide: 1100, quality: 0.55 },
};

/** A picture handed to the codec: a JPEG as it is, or raw 8-bit pixels. */
export type CodecInput =
  | { kind: 'jpeg'; bytes: Uint8Array; channels: 1 | 3; width: number; height: number }
  | { kind: 'raw'; pixels: Uint8Array; channels: 1 | 3; width: number; height: number };

/**
 * Re-encodes a picture as a JPEG no larger than `maxSide` on its long edge.
 * The worker does this with OffscreenCanvas; tests pass their own.
 */
export type JpegCodec = (
  input: CodecInput,
  maxSide: number,
  quality: number,
) => Promise<{ bytes: Uint8Array; width: number; height: number } | null>;

/** Unzips a Flate stream with the browser's own decompressor. */
export async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function name(dict: PDFDict, key: string): string | undefined {
  const value = dict.get(PDFName.of(key));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

function filterOf(dict: PDFDict): string | undefined {
  const value = dict.get(PDFName.of('Filter'));
  if (value instanceof PDFName) return value.decodeText();
  if (value instanceof PDFArray && value.size() === 1) {
    const only = value.get(0);
    if (only instanceof PDFName) return only.decodeText();
  }
  return undefined;
}

function number(dict: PDFDict, key: string): number | undefined {
  const value = dict.get(PDFName.of(key));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
}

/**
 * Which pictures can be made smaller without changing how they look: plain
 * 8-bit colour or grey, stored as JPEG or zipped pixels. Anything with a colour
 * key, a decode array, CMYK, a predictor or an unusual colour space is left as
 * it is, because re-encoding it risks changing its colours.
 */
export async function candidate(
  stream: PDFRawStream,
  doc: PDFDocument,
): Promise<CodecInput | null> {
  const dict = stream.dict;
  if (name(dict, 'Subtype') !== 'Image') return null;
  if (dict.has(PDFName.of('ImageMask')) || dict.has(PDFName.of('Mask'))) return null;
  if (dict.has(PDFName.of('Decode')) || dict.has(PDFName.of('DecodeParms'))) return null;
  if (number(dict, 'BitsPerComponent') !== 8) return null;
  const width = number(dict, 'Width');
  const height = number(dict, 'Height');
  if (!width || !height) return null;

  const space = dict.get(PDFName.of('ColorSpace'));
  const resolved = space && doc.context.lookup(space);
  const channels =
    resolved instanceof PDFName && resolved.decodeText() === 'DeviceRGB'
      ? 3
      : resolved instanceof PDFName && resolved.decodeText() === 'DeviceGray'
        ? 1
        : null;
  if (!channels) return null;

  const filter = filterOf(dict);
  if (filter === 'DCTDecode') {
    return { kind: 'jpeg', bytes: stream.contents, channels, width, height };
  }
  if (filter === 'FlateDecode') {
    let pixels: Uint8Array;
    try {
      pixels = await inflate(stream.contents);
    } catch {
      return null;
    }
    if (pixels.length < width * height * channels) return null;
    return { kind: 'raw', pixels, channels, width, height };
  }
  return null;
}

/**
 * Makes a PDF smaller by re-encoding its pictures, which is where nearly all of
 * a large PDF's size is. Text and drawings are already compact and stay exactly
 * as they were. A picture is only replaced when the new one is clearly smaller.
 */
export async function compressImages(
  doc: PDFDocument,
  level: CompressLevel,
  codec: JpegCodec,
  onProgress?: ProgressFn,
): Promise<{ replaced: number; skipped: number; warnings: Warning[] }> {
  const { maxSide, quality } = LEVELS[level];
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && name(object.dict, 'Subtype') === 'Image') {
      images.push([ref, object]);
    }
  }

  let replaced = 0;
  let skipped = 0;
  for (const [i, [ref, stream]] of images.entries()) {
    onProgress?.({ phase: 'reading', unit: 'image', done: i + 1, total: images.length });
    const input = await candidate(stream, doc);
    if (!input) {
      skipped += 1;
      continue;
    }
    const out = await codec(input, maxSide, quality);
    if (!out || out.bytes.length > stream.contents.length * 0.95) continue;

    const dict = stream.dict.clone(doc.context);
    dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    // A canvas always writes three-channel JPEGs, grey pictures included.
    dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
    dict.set(PDFName.of('Width'), PDFNumber.of(out.width));
    dict.set(PDFName.of('Height'), PDFNumber.of(out.height));
    dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    dict.delete(PDFName.of('DecodeParms'));
    dict.delete(PDFName.of('Length'));
    doc.context.assign(ref, PDFRawStream.of(dict, out.bytes));
    replaced += 1;
  }

  const warnings: Warning[] = [];
  if (replaced > 0) {
    warnings.push(
      note(
        `${replaced} ${replaced === 1 ? 'picture was' : 'pictures were'} saved at a lower quality. Text stays sharp; zoom in on photos to check they still look right.`,
      ),
    );
  }
  if (skipped > 0) {
    warnings.push(
      note(
        `${skipped} ${skipped === 1 ? 'picture was' : 'pictures were'} left as ${skipped === 1 ? 'it was' : 'they were'}, because ${skipped === 1 ? 'it is' : 'they are'} stored in a way Recast cannot shrink without risking the colours.`,
      ),
    );
  }
  return { replaced, skipped, warnings };
}
