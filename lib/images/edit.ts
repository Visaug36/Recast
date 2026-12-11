/// <reference lib="webworker" />

import { changed, lost, note } from '@/lib/registry/shared';
import type { Warning } from '@/lib/registry/types';
import { cropPixels, editedFrame, isUntouched } from './geometry';
import { IMAGE_KIND_LABEL } from './detect';
import { decode, hasTransparency } from './raster';
import {
  MAX_OUTPUT_PIXELS,
  OUTPUT_LABEL,
  OUTPUT_MIME,
  hasExif,
  isAnimated,
  outputKind,
  outputName,
  targetSize,
  type ImageEditRequest,
  type ImageEditResult,
  type OutputKind,
} from './tools';
import { NO_EDIT } from './types';

/** How much of the file is read to find EXIF and animation chunks. */
const HEAD_BYTES = 256 * 1024;

/** The browser cannot write this kind of picture. Safari cannot write WebP. */
export class EncodeUnsupportedError extends Error {
  constructor(readonly kind: OutputKind) {
    super(`This browser cannot write ${OUTPUT_LABEL[kind]}`);
    this.name = 'EncodeUnsupportedError';
  }
}

/**
 * One image through one of the Images workspace's tools, in the worker.
 *
 * The picture is decoded with its EXIF turn applied, turned, flipped and
 * cropped by the same matrix Images to PDF draws with, scaled to its new size
 * and encoded. When none of that would change it, the original bytes come back
 * untouched: no re-encode, so no loss.
 */
export async function editImage(request: ImageEditRequest): Promise<ImageEditResult> {
  const { file, kind: source } = request;
  const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
  const kind = outputKind(source, request.target);
  const edit = request.edit ?? NO_EDIT;
  const warnings: Warning[] = [];
  const name = file.name;

  if (isAnimated(source, head)) {
    warnings.push(lost(`${name} is animated. Only its first frame was kept.`));
  }

  const bitmap = await decode(file);
  try {
    const frame = editedFrame(bitmap.width, bitmap.height, edit);
    const region = cropPixels(edit.crop, frame.width, frame.height);
    const size = targetSize(
      region.w,
      region.h,
      request.resize,
      request.noEnlarge ?? true,
    );

    if (size.heldBack) {
      warnings.push(
        note(
          `${name} is smaller than the size asked for, so it was not made bigger. Turn off "Never make an image bigger" to enlarge it.`,
        ),
      );
    }
    if (size.capped) {
      warnings.push(
        changed(
          `${name} would have been more than ${MAX_OUTPUT_PIXELS / 1_000_000} megapixels, so it was written at ${size.width} × ${size.height} to keep the tab from running out of memory.`,
        ),
      );
    }
    if (size.stretched) {
      warnings.push(
        changed(
          `${name} was stretched to ${size.width} × ${size.height}, which is a different shape from the picture.`,
        ),
      );
    }

    const sameSize = size.width === bitmap.width && size.height === bitmap.height;
    // A JPEG on its side relies on its EXIF tag. Handing it back untouched
    // keeps that tag, so it stays the right way up wherever it is opened.
    const unchanged = isUntouched(edit) && sameSize && kind === source;
    const before = file.size;

    if (unchanged && !request.keepSmaller) {
      warnings.push(
        note(
          `${name} is already a ${OUTPUT_LABEL[kind]} at this size, so it was kept as it was.`,
        ),
      );
      return {
        blob: file,
        filename: outputName(name, kind),
        kind,
        width: bitmap.width,
        height: bitmap.height,
        before,
        after: before,
        untouched: true,
        warnings,
      };
    }

    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D canvas in this worker.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';

    const sx = size.width / region.w;
    const sy = size.height / region.h;
    const [a, b, c, d, e, f] = frame.matrix;
    // Scale to the output, move the crop's corner to the origin, then the edit.
    context.setTransform(sx, 0, 0, sy, -region.x * sx, -region.y * sy);
    context.transform(a, b, c, d, e, f);
    context.drawImage(bitmap, 0, 0);
    context.setTransform(1, 0, 0, 1, 0, 0);

    // JPEG has no transparency. Left alone, the browser fills it with black,
    // so it is put on white, which is what a page looks like behind it.
    if (
      kind === 'jpg' &&
      source !== 'jpg' &&
      hasTransparency(context, size.width, size.height)
    ) {
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, size.width, size.height);
      context.globalCompositeOperation = 'source-over';
      warnings.push(
        changed(
          `${name} has see-through areas, and JPEG cannot keep them, so they are white.`,
        ),
      );
    }

    const blob = await canvas.convertToBlob({
      type: OUTPUT_MIME[kind],
      quality: Math.min(1, Math.max(0.1, request.quality)),
    });
    // A browser that cannot write a type writes PNG instead, without a word.
    if (blob.type !== OUTPUT_MIME[kind]) throw new EncodeUnsupportedError(kind);

    if (request.keepSmaller && blob.size >= before && unchanged) {
      warnings.push(
        note(
          `${name} was already as small as these settings make it, so it was kept as it was.`,
        ),
      );
      return {
        blob: file,
        filename: outputName(name, kind),
        kind,
        width: bitmap.width,
        height: bitmap.height,
        before,
        after: before,
        untouched: true,
        warnings,
      };
    }

    if (source === 'jpg' && hasExif(head)) {
      warnings.push(
        note(
          `The camera details stored in ${name}, such as when and where it was taken, were left out of the new file.`,
        ),
      );
    }
    if (request.keepSmaller && blob.size >= before) {
      warnings.push(
        note(
          `${name} did not get smaller. It is now a ${OUTPUT_LABEL[kind]}${
            kind === 'png'
              ? ', which keeps every pixel, so the quality setting does not apply to it'
              : ''
          }.`,
        ),
      );
    }
    if (source === 'heic' && request.target === 'same') {
      warnings.push(
        note(
          `${name} is a ${IMAGE_KIND_LABEL.heic} photo, which Recast cannot write, so it is now a JPEG.`,
        ),
      );
    }

    return {
      blob,
      filename: outputName(name, kind),
      kind,
      width: size.width,
      height: size.height,
      before,
      after: blob.size,
      untouched: false,
      warnings,
    };
  } finally {
    bitmap.close();
  }
}
