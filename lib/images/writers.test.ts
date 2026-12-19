import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { storedLoops } from './animate';
import { GifWriter, lzw, medianCut, toIndexed } from './gif';
import { ApngWriter, crc32, filterRows } from './png';
import { gifFrames, isAnimated } from './tools';
import { muxWebp, webpChunks } from './webp';

const edge = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, '../../test/fixtures/edges', name)));

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** GIF's LZW, read back: the test's own decoder, written from the GIF89a spec. */
function unlzw(data: Uint8Array, minCode: number, count: number): number[] {
  const clear = 1 << minCode;
  const end = clear + 1;
  let size = minCode + 1;
  let table: number[][] = [];
  const reset = () => {
    table = [];
    for (let i = 0; i < clear; i++) table.push([i]);
    table.push([], []);
    size = minCode + 1;
  };
  reset();
  const out: number[] = [];
  let bit = 0;
  let previous: number[] | undefined;
  const read = () => {
    let code = 0;
    for (let i = 0; i < size; i++, bit++) {
      code |= ((data[bit >> 3]! >> (bit & 7)) & 1) << i;
    }
    return code;
  };
  while (out.length < count) {
    const code = read();
    if (code === clear) {
      reset();
      previous = undefined;
      continue;
    }
    if (code === end) break;
    let entry: number[];
    if (code < table.length) entry = table[code]!;
    else entry = [...previous!, previous![0]!];
    out.push(...entry);
    if (previous) table.push([...previous, entry[0]!]);
    previous = entry;
    if (table.length === 1 << size && size < 12) size++;
  }
  return out;
}

describe('the GIF writer', () => {
  it('packs indexes that read back the same, past a full table', () => {
    const indexes = new Uint8Array(30_000);
    let seed = 7;
    for (let i = 0; i < indexes.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      indexes[i] = (seed >> 16) % (i < 15_000 ? 256 : 4);
    }
    expect(unlzw(lzw(indexes, 8), 8, indexes.length)).toEqual([...indexes]);
    const flat = new Uint8Array(5000).fill(3);
    expect(unlzw(lzw(flat, 2), 2, flat.length)).toEqual([...flat]);
  });

  it('keeps a picture of 256 colours or fewer exactly', () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 0, 0,
    ]);
    const { palette, indexes, transparent } = toIndexed(rgba, 4);
    expect(transparent).toBe(2);
    expect(palette.slice(0, 6)).toEqual([255, 0, 0, 0, 0, 255]);
    expect([...indexes]).toEqual([0, 1, 0, 2]);
  });

  it('cuts a picture of many colours to 256, close to the original', () => {
    const pixels = 128 * 128;
    const rgba = new Uint8ClampedArray(pixels * 4);
    for (let p = 0; p < pixels; p++) {
      rgba[p * 4] = (p % 128) * 2;
      rgba[p * 4 + 1] = Math.floor(p / 128) * 2;
      rgba[p * 4 + 2] = 128;
      rgba[p * 4 + 3] = 255;
    }
    const { palette, indexes } = toIndexed(rgba, pixels);
    expect(palette.length / 3).toBeLessThanOrEqual(256);
    let worst = 0;
    for (let p = 0; p < pixels; p++) {
      const c = indexes[p]! * 3;
      worst = Math.max(worst, Math.abs(palette[c]! - rgba[p * 4]!));
    }
    expect(worst).toBeLessThanOrEqual(24);
    expect(medianCut(rgba, pixels, 16)).toHaveLength(16);
  });

  it('finishes when the heaviest colour of a box sorts last', () => {
    // Two colours, the second used far more: the old split put both in one
    // half, left the other empty, and picked the same box for ever.
    const pixels = 101;
    const rgba = new Uint8ClampedArray(pixels * 4);
    for (let p = 0; p < pixels; p++) {
      rgba.set(p === 0 ? [8, 8, 8, 255] : [248, 248, 248, 255], p * 4);
    }
    const colours = medianCut(rgba, pixels, 4);
    expect(colours).toHaveLength(2);
    expect(colours).toContainEqual([12, 12, 12]);
    expect(colours).toContainEqual([252, 252, 252]);
  });

  it('writes an animated GIF with two frames, a loop and its delays', async () => {
    const red = new Uint8ClampedArray(6 * 4 * 4)
      .fill(0)
      .map((_, i) => [220, 40, 40, 255][i % 4]!);
    const blue = red.map((_, i) => [40, 40, 220, 255][i % 4]!);
    const gif = new GifWriter({ width: 6, height: 4, loops: 0 });
    gif.add({ rgba: red, delay: 500 });
    gif.add({ rgba: blue, delay: 250 });
    const bytes = await bytesOf(gif.finish());
    expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a');
    expect(bytes[6]).toBe(6);
    expect(bytes[8]).toBe(4);
    expect(String.fromCharCode(...bytes.subarray(16, 27))).toBe('NETSCAPE2.0');
    expect(bytes.at(-1)).toBe(0x3b);
    expect(gifFrames(bytes)).toBe(2);
    expect(isAnimated('gif', bytes)).toBe(true);
    // The two delays, in hundredths of a second.
    const delays: number[] = [];
    for (let i = 0; i + 5 < bytes.length; i++) {
      if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 4) {
        delays.push(bytes[i + 4]! | (bytes[i + 5]! << 8));
      }
    }
    expect(delays).toEqual([50, 25]);
  });

  it('counts the frames in a real animated GIF, and one in a still', async () => {
    expect(gifFrames(edge('animated.gif'))).toBe(2);
    const still = new GifWriter({ width: 2, height: 2 });
    still.add({ rgba: new Uint8ClampedArray(16).fill(255), delay: 0 });
    const bytes = await bytesOf(still.finish());
    expect(gifFrames(bytes)).toBe(1);
    expect(isAnimated('gif', bytes)).toBe(false);
  });
});

describe('the PNG writer', () => {
  it('filters rows that unfilter to the same pixels', () => {
    const width = 9;
    const height = 7;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37 + (i >> 5) * 11) & 0xff;
    const filtered = filterRows(rgba, width, height);
    const stride = width * 4;
    const back = new Uint8Array(rgba.length);
    for (let y = 0; y < height; y++) {
      const type = filtered[y * (stride + 1)]!;
      for (let x = 0; x < stride; x++) {
        const a = x >= 4 ? back[y * stride + x - 4]! : 0;
        const b = y > 0 ? back[(y - 1) * stride + x]! : 0;
        const c = x >= 4 && y > 0 ? back[(y - 1) * stride + x - 4]! : 0;
        const p = a + b - c;
        const paeth =
          Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
            ? a
            : Math.abs(p - b) <= Math.abs(p - c)
              ? b
              : c;
        const predicted = [0, a, b, 0, paeth][type]!;
        back[y * stride + x] = (filtered[y * (stride + 1) + 1 + x]! + predicted) & 0xff;
      }
    }
    expect([...back]).toEqual([...rgba]);
  });

  it('checks chunks the way every PNG reader does', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
  });

  it('writes an animated PNG: acTL, a frame control each, IDAT then fdAT', async () => {
    const png = new ApngWriter(3, 2, 2, 0);
    await png.add({ rgba: new Uint8ClampedArray(24).fill(200), delay: 100 });
    await png.add({ rgba: new Uint8ClampedArray(24).fill(50), delay: 300 });
    const bytes = await bytesOf(png.finish());
    const view = new DataView(bytes.buffer);
    const chunks: { type: string; body: Uint8Array }[] = [];
    for (let at = 8; at < bytes.length;) {
      const length = view.getUint32(at);
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      const body = bytes.subarray(at + 8, at + 8 + length);
      expect(view.getUint32(at + 8 + length)).toBe(
        crc32(bytes.subarray(at + 4, at + 8 + length)),
      );
      chunks.push({ type, body });
      at += 12 + length;
    }
    expect(chunks.map((c) => c.type)).toEqual([
      'IHDR',
      'acTL',
      'fcTL',
      'IDAT',
      'fcTL',
      'fdAT',
      'IEND',
    ]);
    expect(isAnimated('png', bytes)).toBe(true);
    const sequence = chunks
      .filter((c) => c.type === 'fcTL' || c.type === 'fdAT')
      .map((c) => new DataView(c.body.buffer, c.body.byteOffset).getUint32(0));
    expect(sequence).toEqual([0, 1, 2]);
    const second = inflateSync(chunks[5]!.body.subarray(4));
    expect(second.length).toBe(2 * (1 + 3 * 4));
    expect(second[1]).toBe(50);
  });

  it('writes a still PNG with no animation chunks', async () => {
    const png = new ApngWriter(2, 2, 1);
    await png.add({ rgba: new Uint8ClampedArray(16).fill(9), delay: 0 });
    const bytes = await bytesOf(png.finish());
    expect(isAnimated('png', bytes)).toBe(false);
    expect(String.fromCharCode(...bytes.subarray(1, 4))).toBe('PNG');
  });
});

describe('the animated WebP writer', () => {
  it('wraps each frame of a real WebP in ANMF, behind VP8X and ANIM', async () => {
    const source = edge('animated.webp');
    const frame = webpChunks(source).find((c) => c.type === 'ANMF')!;
    // A still WebP holding the fixture's first frame's image data.
    const image = frame.bytes.subarray(8 + 16);
    const still = new Uint8Array(12 + image.length);
    still.set(new TextEncoder().encode('RIFF'));
    new DataView(still.buffer).setUint32(4, 4 + image.length, true);
    still.set(new TextEncoder().encode('WEBP'), 8);
    still.set(image, 12);

    const bytes = await bytesOf(
      muxWebp(
        [
          { bytes: still, delay: 120 },
          { bytes: still, delay: 80 },
        ],
        60,
        40,
        0,
      ),
    );
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    const types = webpChunks(bytes).map((c) => c.type);
    expect(types).toEqual(['VP8X', 'ANIM', 'ANMF', 'ANMF']);
    expect(isAnimated('webp', bytes)).toBe(true);
    const anmf = webpChunks(bytes).filter((c) => c.type === 'ANMF');
    const delay = (c: { bytes: Uint8Array }) =>
      c.bytes[8 + 12]! | (c.bytes[8 + 13]! << 8) | (c.bytes[8 + 14]! << 16);
    expect(anmf.map(delay)).toEqual([120, 80]);
    // Width and height less one, in 24 bits.
    expect(bytes[24]! | (bytes[25]! << 8)).toBe(59);
    expect(bytes[27]! | (bytes[28]! << 8)).toBe(39);
  });

  it('refuses a frame with no image in it', () => {
    const empty = new Uint8Array(12);
    empty.set(new TextEncoder().encode('RIFF'));
    empty.set(new TextEncoder().encode('WEBP'), 8);
    expect(() => muxWebp([{ bytes: empty, delay: 1 }], 1, 1)).toThrow();
  });
});

describe('loop counts', () => {
  it('stores forever as 0, and counts plays or repeats as each format does', () => {
    expect(storedLoops(Infinity, 'gif')).toBe(0);
    expect(storedLoops(Infinity, 'png')).toBe(0);
    expect(storedLoops(2, 'gif')).toBe(2);
    expect(storedLoops(2, 'png')).toBe(3);
    expect(storedLoops(2, 'webp')).toBe(3);
  });
});
