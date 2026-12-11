/// <reference lib="webworker" />

import { changed, lost, note } from '@/lib/registry/shared';
import type { Warning } from '@/lib/registry/types';
import { frameAt, openAnimation, storedLoops, type Animation } from './animate';
import { cropPixels, editedFrame, isUntouched } from './geometry';
import { IMAGE_KIND_LABEL } from './detect';
import { GifWriter } from './gif';
import { ApngWriter } from './png';
import { decode, hasTransparency } from './raster';
import {
  OUTPUT_LABEL,
  OUTPUT_MIME,
  halved,
  hasExif,
  isAnimated,
  outputKind,
  outputName,
  targetSize,
  type ImageEditRequest,
  type ImageEditResult,
  type OutputKind,
} from './tools';
import { NO_EDIT, type ImageKind } from './types';
import { muxWebp, type WebpFrame } from './webp';

/** How much of the file is read to find EXIF and animation chunks. */
const HEAD_BYTES = 256 * 1024;

/** Below this many pixels, a canvas that still fails is not a size problem. */
const SMALLEST_TRY = 250_000;

/** The browser cannot write this kind of picture. Safari cannot write WebP. */
export class EncodeUnsupportedError extends Error {
  constructor(readonly kind: OutputKind) {
    super(`This browser cannot write ${OUTPUT_LABEL[kind]}`);
    this.name = 'EncodeUnsupportedError';
  }
}

/** The browser would not give a canvas this big. */
class CanvasTooBigError extends Error {
  constructor(width: number, height: number) {
    super(`No canvas at ${width} × ${height}`);
    this.name = 'CanvasTooBigError';
  }
}

interface Size {
  width: number;
  height: number;
}

/** What the drawing steps share: where the picture goes and how it is turned. */
interface Plan {
  region: { x: number; y: number; w: number; h: number };
  matrix: readonly [number, number, number, number, number, number];
}

/**
 * One image through one of the Images workspace's tools, in the worker.
 *
 * The picture is decoded with its EXIF turn applied, turned, flipped and
 * cropped by the same matrix Images to PDF draws with, scaled to its new size
 * and encoded. When none of that would change it, the original bytes come back
 * untouched: no re-encode, so no loss.
 *
 * An animated GIF, PNG or WebP keeps every frame when it is written as GIF, PNG
 * or WebP. A picture is written at the size asked for, up to what this browser
 * can hold; past that it steps down and says so.
 */
export async function editImage(request: ImageEditRequest): Promise<ImageEditResult> {
  const { file, kind: source } = request;
  const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
  let kind = outputKind(source, request.target);
  const edit = request.edit ?? NO_EDIT;
  const warnings: Warning[] = [];
  const name = file.name;
  const before = file.size;
  const recovered = request.pixels !== undefined;

  let bitmap = request.pixels ?? (await decode(file));
  try {
    if (recovered) {
      const whole = bitmap.height;
      bitmap = await withoutMissingRows(bitmap);
      warnings.push(
        changed(
          bitmap.height < whole
            ? `${name} ends early, so the part that is there, ${bitmap.width} × ${bitmap.height}, was kept and the empty strip below it was left off.`
            : `${name} is damaged, so Recast kept what this browser could read of it.`,
        ),
      );
    }

    const frame = editedFrame(bitmap.width, bitmap.height, edit);
    const region = cropPixels(edit.crop, frame.width, frame.height);
    const plan: Plan = { region, matrix: frame.matrix };
    const size = targetSize(
      region.w,
      region.h,
      request.resize,
      request.noEnlarge ?? true,
      request.maxPixels,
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
          `${name} would have needed more memory than this browser looks able to spare, so it was written at ${size.width} × ${size.height}.`,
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
    // An animation handed back untouched keeps every frame.
    const unchanged = !recovered && isUntouched(edit) && sameSize && kind === source;

    if (unchanged && !request.keepSmaller) {
      warnings.push(
        note(
          `${name} is already a ${OUTPUT_LABEL[kind]} at this size, so it was kept as it was.`,
        ),
      );
      return untouchedResult(file, kind, bitmap, warnings);
    }

    let written: Written | undefined;
    if (!recovered && kind !== 'jpg') {
      const animation = await openAnimation(file, source);
      if (animation) {
        try {
          written = await writeAnimation(animation, plan, size, kind, request.quality);
        } finally {
          animation.decoder.close();
        }
      } else if (isAnimated(source, head)) {
        warnings.push(
          lost(
            `This browser cannot read ${name} frame by frame, so only its first frame was kept. Chrome and Edge keep the animation.`,
          ),
        );
      }
    } else if (!recovered && isAnimated(source, head)) {
      warnings.push(
        lost(
          `${name} moves, and a JPEG cannot, so only its first frame was kept. Convert it to WebP or PNG to keep it moving.`,
        ),
      );
    }

    if (!written) {
      written = await writeStill(bitmap, plan, size, kind, source, request);
    }
    if (written.smaller) {
      warnings.push(
        changed(
          `This browser could not draw ${name} at ${size.width} × ${size.height}, so it was written at ${written.width} × ${written.height}, the largest it managed.`,
        ),
      );
    }
    kind = written.kind;
    if (written.whitened) {
      warnings.push(
        changed(
          `${name} has see-through areas, and JPEG cannot keep them, so they are white.`,
        ),
      );
    }

    const blob = written.blob;
    if (request.keepSmaller && blob.size >= before && unchanged) {
      warnings.push(
        note(
          `${name} was already as small as these settings make it, so it was kept as it was.`,
        ),
      );
      return untouchedResult(file, kind, bitmap, warnings);
    }

    if (source === 'jpg' && hasExif(head) && !recovered) {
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
            kind === 'png' || kind === 'gif'
              ? ', which keeps every pixel, so the quality setting does not apply to it'
              : ''
          }.`,
        ),
      );
    }
    if ((source === 'heic' || source === 'avif') && request.target === 'same') {
      warnings.push(
        note(
          `${name} is ${source === 'avif' ? 'an' : 'a'} ${IMAGE_KIND_LABEL[source]} picture, which Recast cannot write, so it is now ${kind === 'png' ? 'a PNG, which keeps its see-through areas' : 'a JPEG'}.`,
        ),
      );
    }

    return {
      blob,
      filename: outputName(name, kind),
      kind,
      width: written.width,
      height: written.height,
      before,
      after: blob.size,
      untouched: false,
      warnings,
    };
  } finally {
    bitmap.close();
  }
}

function untouchedResult(
  file: File,
  kind: OutputKind,
  bitmap: ImageBitmap,
  warnings: Warning[],
): ImageEditResult {
  return {
    blob: file,
    filename: outputName(file.name, kind),
    kind,
    width: bitmap.width,
    height: bitmap.height,
    before: file.size,
    after: file.size,
    untouched: true,
    warnings,
  };
}

interface Written {
  blob: Blob;
  kind: OutputKind;
  width: number;
  height: number;
  /** Written smaller than asked, because the browser could not hold the size. */
  smaller: boolean;
  /** See-through areas were put on white for a JPEG. */
  whitened: boolean;
}

/**
 * A canvas of this size that really holds pixels. A browser asked for more than
 * it can give either refuses outright or hands back a canvas that draws nothing,
 * so one pixel in the far corner is written and read back.
 */
function openCanvas({ width, height }: Size) {
  let canvas: OffscreenCanvas;
  let context: OffscreenCanvasRenderingContext2D | null;
  try {
    canvas = new OffscreenCanvas(width, height);
    context = canvas.getContext('2d');
    if (!context) throw new CanvasTooBigError(width, height);
    context.fillStyle = '#000';
    context.fillRect(width - 1, height - 1, 1, 1);
    const alpha = context.getImageData(width - 1, height - 1, 1, 1).data[3];
    context.clearRect(width - 1, height - 1, 1, 1);
    if (alpha !== 255) throw new CanvasTooBigError(width, height);
  } catch {
    throw new CanvasTooBigError(width, height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

/** Draws one picture or frame onto the canvas, cropped, turned and scaled. */
function draw(
  context: OffscreenCanvasRenderingContext2D,
  image: CanvasImageSource,
  plan: Plan,
  size: Size,
) {
  const { region, matrix } = plan;
  const sx = size.width / region.w;
  const sy = size.height / region.h;
  const [a, b, c, d, e, f] = matrix;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, size.width, size.height);
  // Scale to the output, move the crop's corner to the origin, then the edit.
  context.setTransform(sx, 0, 0, sy, -region.x * sx, -region.y * sy);
  context.transform(a, b, c, d, e, f);
  context.drawImage(image, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * Tries the size asked for, then half the pixels each time the browser cannot
 * hold it, down to a quarter of a megapixel.
 */
async function largest<T>(size: Size, attempt: (size: Size) => Promise<T>) {
  let trying = size;
  for (;;) {
    try {
      return { value: await attempt(trying), size: trying };
    } catch (cause) {
      if (cause instanceof EncodeUnsupportedError) throw cause;
      if (trying.width * trying.height <= SMALLEST_TRY) throw cause;
      console.warn(
        `[recast] ${trying.width} × ${trying.height} failed; trying smaller`,
        cause,
      );
      trying = halved(trying.width, trying.height);
    }
  }
}

async function writeStill(
  bitmap: ImageBitmap,
  plan: Plan,
  size: Size,
  wanted: OutputKind,
  source: ImageKind,
  request: ImageEditRequest,
): Promise<Written> {
  const { value, size: made } = await largest(size, async (trying) => {
    const { canvas, context } = openCanvas(trying);
    draw(context, bitmap, plan, trying);
    let kind = wanted;
    let whitened = false;
    if (
      kind === 'jpg' &&
      source !== 'jpg' &&
      hasTransparency(context, trying.width, trying.height)
    ) {
      if (source === 'avif' && request.target === 'same') {
        // An AVIF with see-through areas keeps them as a PNG rather than lose them to white.
        kind = 'png';
      } else {
        // JPEG has no transparency. Left alone, the browser fills it with black,
        // so it is put on white, which is what a page looks like behind it.
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, trying.width, trying.height);
        context.globalCompositeOperation = 'source-over';
        whitened = true;
      }
    }
    if (kind === 'gif') {
      const gif = new GifWriter({ width: trying.width, height: trying.height });
      gif.add({
        rgba: context.getImageData(0, 0, trying.width, trying.height).data,
        delay: 0,
      });
      return { blob: gif.finish(), kind, whitened };
    }
    const blob = await canvas.convertToBlob({
      type: OUTPUT_MIME[kind],
      quality: Math.min(1, Math.max(0.1, request.quality)),
    });
    // A browser that cannot write a type writes PNG instead, without a word.
    if (blob.type !== OUTPUT_MIME[kind]) throw new EncodeUnsupportedError(kind);
    return { blob, kind, whitened };
  });
  return {
    ...value,
    width: made.width,
    height: made.height,
    smaller: made.width !== size.width || made.height !== size.height,
  };
}

/** Every frame, drawn the same way and written into one moving picture. */
async function writeAnimation(
  animation: Animation,
  plan: Plan,
  size: Size,
  kind: Exclude<OutputKind, 'jpg'>,
  quality: number,
): Promise<Written> {
  const { value: opened, size: made } = await largest(size, async (trying) =>
    openCanvas(trying),
  );
  const { canvas, context } = opened;
  const { width, height } = made;
  const smaller = width !== size.width || height !== size.height;

  if (kind === 'webp') {
    const frames: WebpFrame[] = [];
    for (let i = 0; i < animation.frames; i++) {
      const { image, delay } = await frameAt(animation, i);
      try {
        draw(context, image, plan, made);
      } finally {
        image.close();
      }
      const blob = await canvas.convertToBlob({
        type: 'image/webp',
        quality: Math.min(1, Math.max(0.1, quality)),
      });
      if (blob.type !== 'image/webp') throw new EncodeUnsupportedError('webp');
      frames.push({ bytes: new Uint8Array(await blob.arrayBuffer()), delay });
    }
    const blob = muxWebp(frames, width, height, storedLoops(animation.repeats, 'webp'));
    return { blob, kind, width, height, smaller, whitened: false };
  }

  if (kind === 'png') {
    const png = new ApngWriter(
      width,
      height,
      animation.frames,
      storedLoops(animation.repeats, 'png'),
    );
    for (let i = 0; i < animation.frames; i++) {
      const { image, delay } = await frameAt(animation, i);
      try {
        draw(context, image, plan, made);
      } finally {
        image.close();
      }
      await png.add({ rgba: context.getImageData(0, 0, width, height).data, delay });
    }
    return { blob: png.finish(), kind, width, height, smaller, whitened: false };
  }

  // A GIF that played once has no loop block; one with any other count does.
  const gif = new GifWriter({
    width,
    height,
    loops: animation.repeats === 0 ? undefined : storedLoops(animation.repeats, 'gif'),
  });
  for (let i = 0; i < animation.frames; i++) {
    const { image, delay } = await frameAt(animation, i);
    try {
      draw(context, image, plan, made);
    } finally {
      image.close();
    }
    gif.add({ rgba: context.getImageData(0, 0, width, height).data, delay });
  }
  return { blob: gif.finish(), kind, width, height, smaller, whitened: false };
}

/**
 * A damaged file read only in part leaves see-through rows where its data ran
 * out. Those rows are left off, so the picture ends where its data does.
 */
async function withoutMissingRows(bitmap: ImageBitmap): Promise<ImageBitmap> {
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) return bitmap;
  context.drawImage(bitmap, 0, 0);
  const band = Math.max(1, Math.floor(1_000_000 / Math.max(1, width)));
  let last = -1;
  for (let bottom = height; bottom > 0 && last < 0; bottom -= band) {
    const top = Math.max(0, bottom - band);
    const data = context.getImageData(0, top, width, bottom - top).data;
    for (let row = bottom - top - 1; row >= 0 && last < 0; row--) {
      const start = row * width * 4;
      for (let i = start + 3; i < start + width * 4; i += 4) {
        if (data[i]! > 0) {
          last = top + row;
          break;
        }
      }
    }
  }
  if (last < 0 || last === height - 1) return bitmap;
  const kept = await createImageBitmap(bitmap, 0, 0, width, last + 1);
  bitmap.close();
  return kept;
}
