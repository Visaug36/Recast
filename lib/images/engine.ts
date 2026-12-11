/// <reference lib="webworker" />

import type { ConversionResult, ProgressFn, Warning } from '@/lib/registry/types';
import { assemble, combinedFilename, stemOf, type PreparedPage } from './assemble';
import { jpegOrientation } from './exif';
import { cropPixels, editedFrame, isUntouched } from './geometry';
import { layoutPage, within } from './layout';
import type { PageRequest, PdfSettings } from './types';

/**
 * The most pixels one page is drawn at. 25 megapixels is a 6000 × 4000 photo,
 * which prints sharp at A4 several times over; past it a phone's tab runs out
 * of memory before the PDF is written, and nothing in the page gains.
 */
export const MAX_PIXELS = 25_000_000;

/**
 * Images to PDF, in the worker.
 *
 * Each photo is decoded with its EXIF orientation applied, edited on an
 * OffscreenCanvas, encoded, and released before the next one is opened — so
 * the peak is one photo's pixels, however many pages there are.
 */
export async function imagesToPdf(
  requests: readonly PageRequest[],
  settings: PdfSettings,
  onProgress?: ProgressFn,
): Promise<ConversionResult> {
  const warnings: Warning[] = [];
  const pages: PreparedPage[] = [];
  let downscaled = 0;

  for (const [index, request] of requests.entries()) {
    onProgress?.({ phase: 'reading', unit: 'page', done: index, total: requests.length });
    const { page, reduced } = await preparePage(request, settings);
    pages.push(page);
    if (reduced) downscaled += 1;
  }

  onProgress?.({ phase: 'writing' });

  if (downscaled > 0) {
    warnings.push({
      severity: 'changed',
      message:
        downscaled === 1
          ? 'One photo was larger than 25 megapixels and was drawn at that size to keep the tab from running out of memory.'
          : `${downscaled} photos were larger than 25 megapixels and were drawn at that size to keep the tab from running out of memory.`,
    });
  }

  const stems = requests.map((r) => stemOf(r.file.name));
  const files = await assemble(pages, settings.output, combinedFilename(stems));
  return { files, warnings };
}

async function preparePage(request: PageRequest, settings: PdfSettings) {
  const { file, kind, edit } = request;
  const stem = stemOf(file.name);
  const bitmap = await decode(file);

  try {
    const frame = editedFrame(bitmap.width, bitmap.height, edit);
    const cropped = cropPixels(edit.crop, frame.width, frame.height);
    const layout = layoutPage(cropped.w, cropped.h, settings);
    const crop = layout.crop ? within(edit.crop, layout.crop) : edit.crop;

    // The original bytes go in untouched when nothing would change them: no
    // re-encoding, so no generation loss. A JPEG qualifies only when it needs
    // no EXIF turn, because a PDF reader ignores EXIF.
    if (isUntouched(edit) && !layout.crop && bitmap.width * bitmap.height <= MAX_PIXELS) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (kind === 'jpg' && jpegOrientation(bytes) === 1) {
        return {
          page: { bytes, type: 'jpg', layout, stem } satisfies PreparedPage,
          reduced: false,
        };
      }
      if (kind === 'png') {
        return {
          page: { bytes, type: 'png', layout, stem } satisfies PreparedPage,
          reduced: false,
        };
      }
    }

    const region = cropPixels(crop, frame.width, frame.height);
    const area = region.w * region.h;
    const factor = area > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / area) : 1;
    const outW = Math.max(1, Math.round(region.w * factor));
    const outH = Math.max(1, Math.round(region.h * factor));

    const canvas = new OffscreenCanvas(outW, outH);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas in this worker.');
    context.imageSmoothingQuality = 'high';

    const [a, b, c, d, e, f] = frame.matrix;
    // Scale to the output, move the crop's corner to the origin, then the edit.
    context.setTransform(factor, 0, 0, factor, -region.x * factor, -region.y * factor);
    context.transform(a, b, c, d, e, f);
    context.drawImage(bitmap, 0, 0);

    const transparent = kind !== 'jpg' && hasTransparency(context, outW, outH);
    const blob = await canvas.convertToBlob(
      transparent ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 },
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // The cover crop is already cut from the pixels; the box is what remains.
    const finalLayout = { page: layout.page, box: layout.box };

    return {
      page: {
        bytes,
        type: transparent ? 'png' : 'jpg',
        layout: finalLayout,
        stem,
      } satisfies PreparedPage,
      reduced: factor < 1,
    };
  } finally {
    bitmap.close();
  }
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    // 'from-image' is the default in current browsers; it is spelled out
    // because a photo on its side is the commonest complaint about this tool.
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageDecodeError(file.name);
  }
}

export class ImageDecodeError extends Error {
  constructor(readonly filename: string) {
    super(`Could not decode ${filename}`);
    this.name = 'ImageDecodeError';
  }
}

/** True if any pixel is less than fully opaque. Sampled in rows to bound the cost. */
function hasTransparency(
  context: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
) {
  const rows = Math.max(1, Math.floor(4_000_000 / Math.max(1, width)));
  for (let y = 0; y < height; y += rows) {
    const data = context.getImageData(0, y, width, Math.min(rows, height - y)).data;
    for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  }
  return false;
}
