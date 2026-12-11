/**
 * Animated WebP, put together from stills the browser's own encoder wrote.
 *
 * Each frame is encoded as an ordinary WebP; its image chunks (and its alpha,
 * when it has some) are lifted out and wrapped in an `ANMF` frame. The result is
 * the extended format with an `ANIM` block, which every browser that reads WebP
 * plays.
 */

export interface WebpFrame {
  /** A whole WebP file for this frame, as `convertToBlob` wrote it. */
  bytes: Uint8Array;
  /** Milliseconds. */
  delay: number;
}

interface Chunk {
  type: string;
  /** The whole chunk: header, body and padding byte. */
  bytes: Uint8Array;
}

/** The chunks of a WebP file, after its 12-byte RIFF header. */
export function webpChunks(file: Uint8Array): Chunk[] {
  const ascii = (from: number) => String.fromCharCode(...file.subarray(from, from + 4));
  if (ascii(0) !== 'RIFF' || ascii(8) !== 'WEBP') throw new Error('Not a WebP file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const chunks: Chunk[] = [];
  let offset = 12;
  while (offset + 8 <= file.length) {
    const size = view.getUint32(offset + 4, true);
    const end = Math.min(file.length, offset + 8 + size + (size & 1));
    chunks.push({ type: ascii(offset), bytes: file.subarray(offset, end) });
    offset = end;
  }
  return chunks;
}

/** One animated WebP from frames of the same size. */
export function muxWebp(
  frames: readonly WebpFrame[],
  width: number,
  height: number,
  /** 0 plays forever. */
  loops = 0,
): Blob {
  let alpha = false;
  const bodies: Uint8Array[] = [];
  for (const frame of frames) {
    const image = webpChunks(frame.bytes).filter((c) =>
      ['ALPH', 'VP8 ', 'VP8L'].includes(c.type),
    );
    if (!image.some((c) => c.type === 'VP8 ' || c.type === 'VP8L')) {
      throw new Error('A frame has no image data');
    }
    if (image.some((c) => c.type === 'ALPH' || c.type === 'VP8L')) alpha = true;

    const length = 16 + image.reduce((sum, c) => sum + c.bytes.length, 0);
    const body = new Uint8Array(length);
    // Placed at the top left, whole size; shown for its delay; drawn over
    // nothing, since every frame is whole.
    put24(body, 0, 0);
    put24(body, 3, 0);
    put24(body, 6, width - 1);
    put24(body, 9, height - 1);
    put24(body, 12, Math.max(0, Math.min(0xffffff, Math.round(frame.delay))));
    body[15] = 0b10;
    let at = 16;
    for (const c of image) {
      body.set(c.bytes, at);
      at += c.bytes.length;
    }
    bodies.push(chunk('ANMF', body));
  }

  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x02 | (alpha ? 0x10 : 0);
  put24(vp8x, 4, width - 1);
  put24(vp8x, 7, height - 1);
  const anim = new Uint8Array(6);
  anim[4] = loops & 0xff;
  anim[5] = (loops >> 8) & 0xff;

  const parts = [chunk('VP8X', vp8x), chunk('ANIM', anim), ...bodies];
  const size = 4 + parts.reduce((sum, p) => sum + p.length, 0);
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46]);
  new DataView(header.buffer).setUint32(4, size, true);
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  return new Blob([header, ...parts] as BlobPart[], { type: 'image/webp' });
}

function put24(bytes: Uint8Array, at: number, value: number) {
  bytes[at] = value & 0xff;
  bytes[at + 1] = (value >> 8) & 0xff;
  bytes[at + 2] = (value >> 16) & 0xff;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const padded = body.length + (body.length & 1);
  const out = new Uint8Array(8 + padded);
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 8);
  return out;
}
