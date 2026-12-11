/**
 * A PNG and animated PNG writer, in Recast's own MIT code.
 *
 * Every frame is written as 8-bit RGBA with the same header, which is what an
 * animated PNG needs and what a canvas's own PNG does not promise. Rows are
 * filtered the way most PNG writers do (each row takes whichever filter leaves
 * the smallest sum), and compressed with the browser's own deflate.
 */

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface PngFrame {
  rgba: Uint8ClampedArray;
  /** Milliseconds. */
  delay: number;
}

/** Writes an animated PNG one frame at a time. A single frame makes a still PNG. */
export class ApngWriter {
  private readonly parts: Uint8Array[] = [];
  private sequence = 0;
  private frames = 0;

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly frameCount: number,
    /** 0 plays forever. */
    private readonly loops = 0,
  ) {
    this.parts.push(SIGNATURE);
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header[8] = 8; // bits a channel
    header[9] = 6; // RGBA
    this.parts.push(chunk('IHDR', header));
    if (frameCount > 1) {
      const control = new Uint8Array(8);
      new DataView(control.buffer).setUint32(0, frameCount);
      new DataView(control.buffer).setUint32(4, loops);
      this.parts.push(chunk('acTL', control));
    }
  }

  async add(frame: PngFrame): Promise<void> {
    const data = await deflate(filterRows(frame.rgba, this.width, this.height));
    if (this.frameCount > 1) this.parts.push(chunk('fcTL', this.control(frame.delay)));
    if (this.frames === 0) {
      this.parts.push(chunk('IDAT', data));
    } else {
      const body = new Uint8Array(4 + data.length);
      new DataView(body.buffer).setUint32(0, this.sequence++);
      body.set(data, 4);
      this.parts.push(chunk('fdAT', body));
    }
    this.frames++;
  }

  finish(): Blob {
    this.parts.push(chunk('IEND', new Uint8Array(0)));
    return new Blob(this.parts as BlobPart[], { type: 'image/png' });
  }

  private control(delay: number): Uint8Array {
    const body = new Uint8Array(26);
    const view = new DataView(body.buffer);
    view.setUint32(0, this.sequence++);
    view.setUint32(4, this.width);
    view.setUint32(8, this.height);
    view.setUint32(12, 0);
    view.setUint32(16, 0);
    // The delay as a fraction: milliseconds over a thousand.
    view.setUint16(20, Math.max(0, Math.min(0xffff, Math.round(delay))));
    view.setUint16(22, 1000);
    // Every frame is whole: nothing to clear, and it replaces what was there.
    body[24] = 0;
    body[25] = 0;
    return body;
  }
}

/** Each row behind its filter byte, choosing None, Sub, Up or Paeth per row. */
export function filterRows(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const stride = width * 4;
  const out = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    const up = row - stride;
    let best = 0;
    let bestSum = Infinity;
    for (const type of [0, 1, 2, 4]) {
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const value = rgba[row + x]!;
        const a = x >= 4 ? rgba[row + x - 4]! : 0;
        const b = y > 0 ? rgba[up + x]! : 0;
        const c = x >= 4 && y > 0 ? rgba[up + x - 4]! : 0;
        let predicted = 0;
        if (type === 1) predicted = a;
        else if (type === 2) predicted = b;
        else if (type === 4) predicted = paeth(a, b, c);
        const filtered = (value - predicted) & 0xff;
        sum += filtered < 128 ? filtered : 256 - filtered;
        if (sum >= bestSum) break;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = type;
      }
    }
    const target = y * (stride + 1);
    out[target] = best;
    for (let x = 0; x < stride; x++) {
      const value = rgba[row + x]!;
      const a = x >= 4 ? rgba[row + x - 4]! : 0;
      const b = y > 0 ? rgba[up + x]! : 0;
      const c = x >= 4 && y > 0 ? rgba[up + x - 4]! : 0;
      const predicted = best === 1 ? a : best === 2 ? b : best === 4 ? paeth(a, b, c) : 0;
      out[target + 1 + x] = (value - predicted) & 0xff;
    }
  }
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** zlib-wrapped deflate, which is what a PNG's image data is. */
async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

let table: Uint32Array | undefined;

export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
