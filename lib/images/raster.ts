/// <reference lib="webworker" />

/**
 * Decoding a picture and reading its pixels, shared by Images to PDF and the
 * image tools. Kept apart from the PDF code so the image tools never load it.
 */

export async function decode(file: File): Promise<ImageBitmap> {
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
export function hasTransparency(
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
