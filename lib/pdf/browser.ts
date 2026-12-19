/// <reference lib="webworker" />
import type { ProgressFn } from '@/lib/registry/types';
import { readArrayBuffer } from '@/lib/registry/shared';
import type { CodecInput, JpegCodec } from './compress';
import type { PdfDeps } from './engine';
import { setQpdfWasmUrl } from './protect';
import { openRenderer } from './render';

/**
 * The toolkit's pixel work, done the browser's way inside the worker:
 * OffscreenCanvas to draw and encode, createImageBitmap to decode.
 */

function here(): string {
  const url = import.meta.url;
  return url.slice(0, url.lastIndexOf('/') + 1);
}

setQpdfWasmUrl(`${here()}qpdf.wasm`);

async function bitmapOf(input: CodecInput): Promise<ImageBitmap | null> {
  try {
    if (input.kind === 'jpeg') {
      return await createImageBitmap(
        new Blob([input.bytes as BlobPart], { type: 'image/jpeg' }),
      );
    }
    const { pixels, channels, width, height } = input;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, o = 0; o < rgba.length; i += channels, o += 4) {
      rgba[o] = pixels[i]!;
      rgba[o + 1] = pixels[channels === 3 ? i + 1 : i]!;
      rgba[o + 2] = pixels[channels === 3 ? i + 2 : i]!;
      rgba[o + 3] = 255;
    }
    return await createImageBitmap(new ImageData(rgba, width, height));
  } catch {
    // A picture this browser cannot decode is left exactly as it was.
    return null;
  }
}

const codec: JpegCodec = async (input, maxSide, quality) => {
  const bitmap = await bitmapOf(input);
  if (!bitmap) return null;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  canvas.width = 0;
  canvas.height = 0;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
};

export const browserDeps: PdfDeps = {
  codec,
  render: openRenderer,
  encode: async (canvas, type, quality) => {
    const blob = await canvas.convertToBlob({ type, quality });
    return new Uint8Array(await blob.arrayBuffer());
  },
};

/** JPEG pictures of pages, for the organizer and the page pickers. */
export async function thumbnails(
  file: File,
  width: number,
  pages?: readonly number[],
  onProgress?: ProgressFn,
): Promise<Blob[]> {
  const bytes = new Uint8Array(await readArrayBuffer(file));
  const renderer = await openRenderer(bytes, file.name);
  const out: Blob[] = [];
  try {
    const wanted = pages
      ? pages.filter((p) => Number.isInteger(p) && p >= 0 && p < renderer.pageCount)
      : Array.from({ length: renderer.pageCount }, (_, i) => i);
    for (const [done, index] of wanted.entries()) {
      onProgress?.({
        phase: 'reading',
        unit: 'page',
        done: done + 1,
        total: wanted.length,
      });
      const size = await renderer.size(index);
      const canvas = await renderer.render(index, width / Math.max(1, size.width));
      out.push(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await renderer.close();
  }
  return out;
}

/** The words on each asked-for page and where they sit, for the annotator. */
export async function pageWords(
  file: File,
  pages: readonly number[],
): Promise<import('./types').Word[][]> {
  const bytes = new Uint8Array(await readArrayBuffer(file));
  const renderer = await openRenderer(bytes, file.name);
  try {
    const out: import('./types').Word[][] = [];
    for (const index of pages) {
      out.push(
        Number.isInteger(index) && index >= 0 && index < renderer.pageCount
          ? await renderer.words(index)
          : [],
      );
    }
    return out;
  } finally {
    await renderer.close();
  }
}
