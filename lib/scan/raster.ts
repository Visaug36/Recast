/// <reference lib="webworker" />

import type { Raster } from './types';

/** A photo the browser could not open. Its name goes into the message a person sees. */
export class ScanDecodeError extends Error {
  constructor(readonly filename: string) {
    super(`Could not decode ${filename}`);
    this.name = 'ScanDecodeError';
  }
}

/**
 * Opens a photo upright, at most `maxPixels` big, as raw pixels.
 *
 * EXIF orientation is applied by the decoder, so the corners a person drags on
 * the working copy and the corners used on the full photo agree.
 */
export async function readUpright(
  source: Blob,
  name: string,
  maxPixels: number,
): Promise<{ raster: Raster; fullWidth: number; fullHeight: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    throw new ScanDecodeError(name);
  }
  try {
    const fullWidth = bitmap.width;
    const fullHeight = bitmap.height;
    const area = fullWidth * fullHeight;
    const scale = area > maxPixels ? Math.sqrt(maxPixels / area) : 1;
    const width = Math.max(1, Math.round(fullWidth * scale));
    const height = Math.max(1, Math.round(fullHeight * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No 2D canvas in this worker.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    return { raster: { data, width, height }, fullWidth, fullHeight };
  } finally {
    bitmap.close();
  }
}

/** Encodes pixels. PNG for black and white, where it is both smaller and sharper. */
export async function encode(
  raster: Raster,
  type: 'jpg' | 'png',
  quality = 0.9,
): Promise<Blob> {
  const canvas = new OffscreenCanvas(raster.width, raster.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No 2D canvas in this worker.');
  context.putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0);
  return canvas.convertToBlob(
    type === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality },
  );
}
