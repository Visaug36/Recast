import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { OcrDeps, PagePictures, Picture } from './engine';
import type { CoreFactory } from './reader';

/**
 * The reader's needs met in Node, for the tests: the same Tesseract build and
 * English model the browser gets, with pdf.js and a native canvas standing in
 * for the worker's OffscreenCanvas.
 */

const require = createRequire(import.meta.url);

/** pdf.js brings its own canvas for Node; using it keeps the two in step. */
interface NodeCanvas {
  width: number;
  height: number;
  getContext(kind: '2d'): CanvasRenderingContext2D;
  toBuffer(type: 'image/png'): Buffer;
}
interface CanvasModule {
  createCanvas(width: number, height: number): NodeCanvas;
  loadImage(data: Buffer): Promise<{ width: number; height: number }>;
}

function canvasModule(): CanvasModule {
  return require(
    require.resolve('@napi-rs/canvas', { paths: [require.resolve('pdfjs-dist')] }),
  );
}

let model: Uint8Array | undefined;

export function nodeModel(): Uint8Array {
  model ??= gunzipSync(
    readFileSync(
      require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
    ),
  );
  return model;
}

export const nodeCore: CoreFactory = (options) =>
  (require('tesseract.js-core/tesseract-core-simd-lstm.js') as CoreFactory)(options);

export async function nodePicture(file: File): Promise<Picture> {
  const { loadImage, createCanvas } = canvasModule();
  const image = await loadImage(Buffer.from(await file.arrayBuffer()));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(image as unknown as CanvasImageSource, 0, 0);
  return {
    bytes: new Uint8Array(canvas.toBuffer('image/png')),
    type: 'png',
    width: image.width,
    height: image.height,
  };
}

export async function nodePages(bytes: Uint8Array): Promise<PagePictures> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = canvasModule();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    verbosity: 0,
    standardFontDataUrl: `${dirname(require.resolve('pdfjs-dist/package.json'))}/standard_fonts/`,
  });
  const doc = await task.promise;
  return {
    count: doc.numPages,
    async draw(index, dpi) {
      const page = await doc.getPage(index + 1);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = createCanvas(
        Math.floor(viewport.width),
        Math.floor(viewport.height),
      );
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvasContext: context,
        viewport,
        canvas,
      } as unknown as Parameters<typeof page.render>[0]).promise;
      return {
        bytes: new Uint8Array(canvas.toBuffer('image/png')),
        type: 'png',
        width: canvas.width,
        height: canvas.height,
      };
    },
    async textLength(index) {
      const page = await doc.getPage(index + 1);
      const content = await page.getTextContent();
      return content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join('')
        .replace(/\s+/g, '').length;
    },
    close: () => task.destroy(),
  };
}

export const nodeOcrDeps: OcrDeps = {
  core: nodeCore,
  model: async () => nodeModel(),
  picture: nodePicture,
  pages: nodePages,
};

/**
 * A PNG of `lines` set in Times, the way a printed page looks: a page made
 * with pdf-lib and drawn by pdf.js at `dpi`, so no system font is involved.
 */
export async function textPicture(
  lines: readonly string[],
  options: { size?: number; dpi?: number; rotate?: number } = {},
): Promise<Picture> {
  const { PDFDocument, StandardFonts, degrees } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const size = options.size ?? 16;
  const page = doc.addPage([612, Math.max(200, 120 + lines.length * size * 1.75)]);
  lines.forEach((line, i) =>
    page.drawText(line, {
      x: 54,
      y: page.getHeight() - 72 - i * size * 1.75,
      size,
      font,
    }),
  );
  if (options.rotate) page.setRotation(degrees(options.rotate));
  const pages = await nodePages(await doc.save());
  try {
    return await pages.draw(0, options.dpi ?? 300);
  } finally {
    await pages.close();
  }
}
