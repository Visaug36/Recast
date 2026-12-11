/// <reference lib="webworker" />
import { ImageDecodeError } from '@/lib/images/engine';
import { openRenderer } from '@/lib/pdf/render';
import type { OcrDeps, PagePictures, Picture } from './engine';
import type { CoreFactory } from './reader';

/**
 * The reader's needs, met the browser's way inside the worker. Tesseract's
 * WebAssembly and the English model are files beside this chunk, served by
 * Recast itself: nothing is fetched from anywhere else, and the picture never
 * leaves the worker.
 */

/** The folder this chunk was served from, with a trailing slash. */
function here(): string {
  const url = import.meta.url;
  return url.slice(0, url.lastIndexOf('/') + 1);
}

/** Tesseract's assets, in their own folder beside the worker. */
const assets = () => `${here()}ocr/`;

/**
 * A tiny module that uses one SIMD instruction. Browsers without SIMD reject
 * it, and get the plain build instead: slower, but it reads the same.
 */
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0,
  253, 15, 253, 98, 11,
]);

const core: CoreFactory = async (options) => {
  const simd = WebAssembly.validate(SIMD_PROBE);
  const build = simd ? 'tesseract-core-simd-lstm' : 'tesseract-core-lstm';
  const factory = (simd
    ? await import('tesseract.js-core/tesseract-core-simd-lstm.js')
    : await import('tesseract.js-core/tesseract-core-lstm.js')
  ).default as unknown as CoreFactory;
  return factory({
    ...options,
    locateFile: () => `${assets()}${build}.wasm`,
  } as Parameters<CoreFactory>[0]);
};

/** The model, fetched once per worker and kept: it is the same every time. */
let model: Promise<Uint8Array> | undefined;

async function fetchModel(onBytes?: (loaded: number, total: number) => void) {
  const response = await fetch(`${assets()}eng.traineddata.gz`);
  if (!response.ok || !response.body) {
    throw new Error(`The English model could not be loaded (${response.status}).`);
  }
  const total = Number(response.headers.get('content-length')) || 0;
  let loaded = 0;
  const counted = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        loaded += chunk.byteLength;
        if (total > 0) onBytes?.(loaded, total);
        controller.enqueue(chunk);
      },
    }),
  );
  const unzipped = counted.pipeThrough(
    new DecompressionStream('gzip') as unknown as ReadableWritablePair<
      Uint8Array,
      Uint8Array
    >,
  );
  return new Uint8Array(await new Response(unzipped).arrayBuffer());
}

/** Tesseract reads small type best when letters are about 30 pixels tall. */
const MIN_LONG_SIDE = 1500;
/** Beyond this a photo is only slower to read, not better read. */
const MAX_LONG_SIDE = 4200;

async function picture(file: File): Promise<Picture> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (cause) {
    void cause;
    throw new ImageDecodeError(file.name);
  }
  const long = Math.max(bitmap.width, bitmap.height);
  const scale =
    long < MIN_LONG_SIDE
      ? Math.min(2, MIN_LONG_SIDE / long)
      : long > MAX_LONG_SIDE
        ? MAX_LONG_SIDE / long
        : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  // A transparent PNG would read as black text on black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  // A PNG stays PNG, so screenshots keep their sharp edges; a photo is JPEG,
  // which keeps the searchable PDF a sensible size.
  const type = file.type === 'image/png' ? 'png' : 'jpeg';
  const blob = await canvas.convertToBlob(
    type === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 },
  );
  canvas.width = 0;
  canvas.height = 0;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), type, width, height };
}

/** A page is drawn no larger than this on its long side, whatever its size. */
const MAX_PAGE_SIDE = 3500;

async function pages(bytes: Uint8Array, name: string): Promise<PagePictures> {
  const renderer = await openRenderer(bytes, name);
  return {
    count: renderer.pageCount,
    async draw(index, dpi) {
      const size = await renderer.size(index);
      const long = Math.max(size.width, size.height);
      const scale = Math.min(dpi / 72, MAX_PAGE_SIDE / Math.max(1, long));
      const canvas = await renderer.render(index, scale);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const { width, height } = canvas;
      canvas.width = 0;
      canvas.height = 0;
      return {
        bytes: new Uint8Array(await blob.arrayBuffer()),
        type: 'png',
        width,
        height,
      };
    },
    async textLength(index) {
      return (await renderer.text(index)).replace(/\s+/g, '').length;
    },
    close: () => renderer.close(),
  };
}

export const browserOcrDeps: OcrDeps = {
  core,
  model: (onBytes) => {
    model ??= fetchModel(onBytes).catch((cause) => {
      model = undefined;
      throw cause;
    });
    return model;
  },
  picture,
  pages,
};
