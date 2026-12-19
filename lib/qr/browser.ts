/**
 * The browser's half of QR Studio: drawing the SVG to pixels, checking the
 * drawing scans, and reading codes from pictures and the camera.
 *
 * jsQR (Apache-2.0) is loaded on first use, from Recast's own origin like
 * everything else, so the maker and reader pages start small.
 */

type JsQr = typeof import('jsqr').default;
let reader: Promise<JsQr> | undefined;

export function loadReader(): Promise<JsQr> {
  reader ??= import('jsqr').then((m) => m.default);
  return reader;
}

/** Draws an SVG document onto a new canvas, `width` pixels across. */
export async function svgToCanvas(svg: string, width: number, height: number) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The code could not be drawn.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Reads a code from pixels. Tried at the size given and, if that fails, a
 * smaller one: a large sharp photo often reads better scaled down.
 */
export async function decodeCanvas(
  source: HTMLCanvasElement | ImageBitmap | HTMLVideoElement,
  maxSide = 1600,
): Promise<string | null> {
  const jsQR = await loadReader();
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!w || !h) return null;
  for (const side of [maxSide, 900, 500]) {
    const scale = Math.min(1, side / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, cw, ch);
    context.drawImage(source, 0, 0, cw, ch);
    const pixels = context.getImageData(0, 0, cw, ch);
    const found = jsQR(pixels.data, cw, ch, { inversionAttempts: 'attemptBoth' });
    if (found?.data) return found.data;
    if (Math.max(w, h) <= side) break;
  }
  return null;
}

/** Reads a code from a picture file: a photo, a saved code or a screenshot. */
export async function decodeFile(file: Blob): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('unreadable');
  }
  try {
    return await decodeCanvas(bitmap);
  } finally {
    bitmap.close();
  }
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('png'))),
      'image/png',
    ),
  );
}

/**
 * A one-page PDF holding the code at print resolution, the page the size of
 * the code plus a margin. pdf-lib is loaded only when someone asks for one.
 */
export async function pngToPdf(
  png: Blob,
  widthPt: number,
  heightPt: number,
): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle('QR code');
  doc.setCreator('Recast');
  const image = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
  const pad = 36;
  const page = doc.addPage([widthPt + 2 * pad, heightPt + 2 * pad]);
  page.drawImage(image, { x: pad, y: pad, width: widthPt, height: heightPt });
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/** A picture file as a PNG data URL no bigger than 512 a side, for a logo. */
export async function logoFrom(
  file: Blob,
): Promise<{ url: string; aspect: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const aspect = bitmap.width / bitmap.height;
    bitmap.close();
    return { url: canvas.toDataURL('image/png'), aspect };
  } catch {
    return null;
  }
}
