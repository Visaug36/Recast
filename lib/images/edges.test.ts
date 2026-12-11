import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sniffImage } from './detect';
import { inTurn } from './inTurn';
import {
  MAX_OUTPUT_PIXELS,
  hasExif,
  isAnimated,
  outputName,
  readSide,
  targetSize,
} from './tools';

/**
 * The image tools' sums and byte-reading at the edges. The browser check
 * `verify-image-edges.mjs` runs the same cases through the screens; these pin
 * the reasons down where a failure is quick to read.
 */

const edge = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, '../../test/fixtures/edges', name)));

const ftyp = (...brands: string[]) => {
  const size = 8 + brands.length * 4 + 4;
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, size);
  bytes.set(new TextEncoder().encode('ftyp'), 4);
  bytes.set(new TextEncoder().encode(brands[0]), 8);
  brands.slice(1).forEach((b, i) => bytes.set(new TextEncoder().encode(b), 16 + i * 4));
  return bytes;
};

describe('telling pictures apart', () => {
  it('reads a CMYK JPEG as a JPEG', () => {
    expect(sniffImage(edge('cmyk.jpg'))).toBe('jpg');
  });

  it('takes no GIF and no AVIF', () => {
    expect(sniffImage(edge('animated.gif'))).toBeUndefined();
    expect(sniffImage(edge('sample.avif'))).toBeUndefined();
  });

  it('never calls an AVIF a HEIC photo, even when its first brand is the generic one', () => {
    expect(sniffImage(ftyp('mif1', 'avif', 'miaf'))).toBeUndefined();
    expect(sniffImage(ftyp('msf1', 'avis'))).toBeUndefined();
  });

  it('still reads a HEIC photo whose first brand is the generic one', () => {
    expect(sniffImage(ftyp('mif1', 'heic', 'miaf'))).toBe('heic');
    expect(sniffImage(ftyp('mif1', 'miaf', 'MiHE'))).toBe('heic');
    // Only the first 16 bytes: the brands are not known, so it stays HEIC.
    expect(sniffImage(ftyp('mif1', 'avif').subarray(0, 16))).toBe('heic');
  });
});

describe('animation and camera details', () => {
  it('finds the animation in a real animated WebP and APNG', () => {
    expect(isAnimated('webp', edge('animated.webp'))).toBe(true);
    expect(isAnimated('png', edge('animated.png'))).toBe(true);
  });

  it('finds none in a still picture, and none in a PNG cut off mid-chunk', () => {
    const still = new Uint8Array(
      readFileSync(join(__dirname, '../../test/fixtures/transparent.png')),
    );
    expect(isAnimated('png', still)).toBe(false);
    expect(isAnimated('png', still.subarray(0, 20))).toBe(false);
    expect(isAnimated('webp', new Uint8Array(4))).toBe(false);
  });

  it('reads EXIF without running past a damaged segment', () => {
    expect(hasExif(edge('cmyk.jpg'))).toBe(false);
    // A segment that claims no length must not loop for ever.
    const stuck = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xe0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(hasExif(stuck)).toBe(false);
  });
});

describe('names', () => {
  it('names a file that is only an extension "image", never a hidden file', () => {
    expect(outputName('.jpg', 'png')).toBe('image.png');
    expect(outputName('.', 'jpg')).toBe('image.jpg');
  });

  it('keeps dots, spaces and other scripts in the name', () => {
    expect(outputName('trip.2024.final.heic', 'jpg')).toBe('trip.2024.final.jpg');
    expect(outputName('صورة العائلة.png', 'webp')).toBe('صورة العائلة.webp');
    expect(outputName('no-extension', 'png')).toBe('no-extension.png');
  });
});

describe('typed sizes', () => {
  it('reads Arabic and Persian digits, as a phone set to Arabic types them', () => {
    expect(readSide('٣٠٠')).toBe(300);
    expect(readSide('۱۲۰۰ px')).toBe(1200);
  });

  it('refuses zero, minus, fractions, exponents and anything past 16384', () => {
    for (const typed of [
      '0',
      '٠',
      '-5',
      '12.5',
      '1e5',
      '16385',
      '99999999',
      '',
      ' ',
      'px',
    ]) {
      expect(readSide(typed)).toBeUndefined();
    }
    expect(readSide('16384')).toBe(16384);
    expect(readSide('0001')).toBe(1);
  });
});

describe('sizes at the edges', () => {
  it('keeps a one-pixel picture at one pixel, whatever the resize', () => {
    expect(targetSize(1, 1, { mode: 'percent', percent: 25 })).toMatchObject({
      width: 1,
      height: 1,
    });
    expect(targetSize(1, 1, { mode: 'fit', width: 1 })).toMatchObject({
      width: 1,
      height: 1,
    });
  });

  it('keeps a 16384-pixel line at least one pixel thick', () => {
    expect(targetSize(16384, 1, { mode: 'fit', width: 100 })).toMatchObject({
      width: 100,
      height: 1,
    });
    expect(targetSize(16384, 1, { mode: 'percent', percent: 25 })).toMatchObject({
      width: 4096,
      height: 1,
    });
  });

  it('holds the biggest exact size to the pixel limit', () => {
    const size = targetSize(
      400,
      300,
      { mode: 'exact', width: 16384, height: 16384 },
      false,
    );
    expect(size).toMatchObject({
      width: 5000,
      height: 5000,
      capped: true,
      stretched: true,
    });
  });

  it('never writes more than the limit after rounding', () => {
    for (const [w, h] of [
      [8000, 6000],
      [12000, 12000],
      [16384, 16384],
      [30000, 1001],
      [9999, 7777],
    ] as const) {
      const size = targetSize(w, h, undefined);
      expect(size.width * size.height).toBeLessThanOrEqual(MAX_OUTPUT_PIXELS);
    }
  });
});

describe('opening a batch', () => {
  it('opens pictures one at a time, in order', async () => {
    let open = 0;
    let most = 0;
    const seen = await inTurn([3, 1, 2], async (n) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, n));
      open -= 1;
      return n * 10;
    });
    expect(seen).toEqual([30, 10, 20]);
    expect(most).toBe(1);
  });
});
