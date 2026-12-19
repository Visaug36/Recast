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

/** The largest picture file the reader opens; a QR code never needs more. */
export const MAX_PICTURE_BYTES = 100 * 1024 * 1024;
/** Pictures are decoded at most this many pixels a side; the reader scales down further. */
const DECODE_SIDE = 2400;

/** A picture's size without decoding it into a bitmap, or null when it cannot be read. */
function naturalSize(file: Blob): Promise<{ width: number; height: number } | null> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  return new Promise<{ width: number; height: number } | null>((resolve) => {
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve(null);
    image.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/**
 * A picture as a bitmap no larger than DECODE_SIDE a side. A 100-megapixel
 * photo, or a small file that says it is 30 000 pixels wide, decoded whole
 * would be hundreds of megabytes; on a phone that ends the tab.
 */
async function pictureBitmap(file: Blob): Promise<ImageBitmap | HTMLCanvasElement> {
  const size = await naturalSize(file);
  const side = size ? Math.max(size.width, size.height) : 0;
  try {
    if (size && side > DECODE_SIDE) {
      const scale = DECODE_SIDE / side;
      return await createImageBitmap(file, {
        resizeWidth: Math.max(1, Math.round(size.width * scale)),
        resizeHeight: Math.max(1, Math.round(size.height * scale)),
        resizeQuality: 'high',
      });
    }
    return await createImageBitmap(file);
  } catch {
    // An SVG, which createImageBitmap turns away in some browsers, still draws
    // through an image element.
    if (!size) throw new Error('unreadable');
    const scale = Math.min(1, DECODE_SIDE / side);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('unreadable'));
        image.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Reads a code from a picture file: a photo, a saved code or a screenshot. */
export async function decodeFile(file: Blob): Promise<string | null> {
  if (file.size > MAX_PICTURE_BYTES) throw new Error('too-big');
  let picture: ImageBitmap | HTMLCanvasElement;
  try {
    picture = await pictureBitmap(file);
  } catch {
    throw new Error('unreadable');
  }
  try {
    return await decodeCanvas(picture);
  } finally {
    if ('close' in picture) picture.close();
    else {
      picture.width = 0;
      picture.height = 0;
    }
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
  if (file.size > MAX_PICTURE_BYTES) return null;
  try {
    const picture = await pictureBitmap(file);
    const scale = Math.min(1, 512 / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const aspect = picture.width / picture.height;
    if ('close' in picture) picture.close();
    return { url: canvas.toDataURL('image/png'), aspect };
  } catch {
    return null;
  }
}
