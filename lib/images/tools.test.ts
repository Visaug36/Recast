import { describe, expect, it } from 'vitest';
import {
  CANVAS_MAX_AREA,
  hasExif,
  isAnimated,
  outputKind,
  outputName,
  readSide,
  saving,
  targetSize,
} from './tools';

describe('outputKind', () => {
  it('keeps the kind for "same", and writes HEIC as JPEG', () => {
    expect(outputKind('png', 'same')).toBe('png');
    expect(outputKind('webp', 'same')).toBe('webp');
    expect(outputKind('heic', 'same')).toBe('jpg');
    expect(outputKind('png', 'webp')).toBe('webp');
  });
});

describe('outputName', () => {
  it('swaps the extension, and names a nameless file', () => {
    expect(outputName('holiday.heic', 'jpg')).toBe('holiday.jpg');
    expect(outputName('scan.final.PNG', 'webp')).toBe('scan.final.webp');
    expect(outputName('noext', 'png')).toBe('noext.png');
    expect(outputName('.png', 'png')).toBe('image.png');
  });
});

describe('targetSize', () => {
  it('leaves the size alone with no resize', () => {
    expect(targetSize(1200, 800, undefined)).toEqual({
      width: 1200,
      height: 800,
      heldBack: false,
      capped: false,
      stretched: false,
    });
  });

  it('scales by a percentage, keeping the shape', () => {
    const size = targetSize(1200, 800, { mode: 'percent', percent: 25 });
    expect([size.width, size.height]).toEqual([300, 200]);
  });

  it('fits in a box, with either side left open', () => {
    expect(
      targetSize(4000, 3000, { mode: 'fit', width: 1000, height: 1000 }),
    ).toMatchObject({
      width: 1000,
      height: 750,
    });
    expect(targetSize(4000, 3000, { mode: 'fit', height: 600 })).toMatchObject({
      width: 800,
      height: 600,
    });
    expect(targetSize(4000, 3000, { mode: 'fit' })).toMatchObject({
      width: 4000,
      height: 3000,
    });
  });

  it('says when an exact size stretches the picture', () => {
    expect(
      targetSize(400, 300, { mode: 'exact', width: 200, height: 200 }),
    ).toMatchObject({
      width: 200,
      height: 200,
      stretched: true,
    });
    expect(
      targetSize(400, 300, { mode: 'exact', width: 200, height: 150 }).stretched,
    ).toBe(false);
  });

  it('never enlarges unless told to', () => {
    expect(targetSize(300, 200, { mode: 'percent', percent: 200 })).toMatchObject({
      width: 300,
      height: 200,
      heldBack: true,
    });
    expect(targetSize(300, 200, { mode: 'percent', percent: 200 }, false)).toMatchObject({
      width: 600,
      height: 400,
      heldBack: false,
    });
    // A stretch that is bigger on one side only: that side is held back.
    expect(
      targetSize(300, 200, { mode: 'exact', width: 600, height: 100 }),
    ).toMatchObject({
      width: 300,
      height: 100,
      heldBack: true,
      stretched: true,
    });
  });

  it('holds the result to the pixel limit, keeping the shape', () => {
    const size = targetSize(10_000, 10_000, undefined, true, 25_000_000);
    expect(size.capped).toBe(true);
    expect(size.width * size.height).toBeLessThanOrEqual(25_000_000);
    expect(targetSize(20_000, 20_000, undefined).width ** 2).toBeLessThanOrEqual(
      CANVAS_MAX_AREA,
    );
    expect(size.width).toBe(size.height);
  });

  it('never goes below one pixel', () => {
    expect(targetSize(10, 10, { mode: 'percent', percent: 1 })).toMatchObject({
      width: 1,
      height: 1,
    });
  });
});

describe('readSide', () => {
  it('reads a number of pixels and refuses anything else', () => {
    expect(readSide('1200')).toBe(1200);
    expect(readSide(' 640 px')).toBe(640);
    expect(readSide('0')).toBeUndefined();
    expect(readSide('12.5')).toBe(13);
    expect(readSide('99999')).toBeUndefined();
    expect(readSide('20000')).toBe(20000);
    expect(readSide('wide')).toBeUndefined();
  });
});

describe('saving', () => {
  it('is a whole percent, and nothing when the file did not shrink', () => {
    expect(saving(1000, 250)).toBe(75);
    expect(saving(1000, 1000)).toBeUndefined();
    expect(saving(1000, 1200)).toBeUndefined();
    expect(saving(0, 0)).toBeUndefined();
  });
});

/** Builds bytes from strings and numbers, the way a file's header is written. */
function bytes(...parts: (string | number[])[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') for (const ch of part) out.push(ch.charCodeAt(0));
    else out.push(...part);
  }
  return new Uint8Array(out);
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('isAnimated', () => {
  it('finds the animation flag of an extended WebP', () => {
    const animated = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0x02]);
    const still = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0x10]);
    const simple = bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [10, 0, 0, 0], [0x02]);
    expect(isAnimated('webp', animated)).toBe(true);
    expect(isAnimated('webp', still)).toBe(false);
    expect(isAnimated('webp', simple)).toBe(false);
  });

  it('finds an APNG by its acTL chunk before the pixels', () => {
    const ihdr = [...u32(13), ...bytes('IHDR'), ...new Array(13).fill(0), 0, 0, 0, 0];
    const actl = [...u32(8), ...bytes('acTL'), ...new Array(8).fill(0), 0, 0, 0, 0];
    const idat = [...u32(0), ...bytes('IDAT'), 0, 0, 0, 0];
    const apng = bytes(PNG_SIGNATURE, ihdr, actl, idat);
    const png = bytes(PNG_SIGNATURE, ihdr, idat, actl);
    expect(isAnimated('png', apng)).toBe(true);
    expect(isAnimated('png', png)).toBe(false);
    expect(isAnimated('jpg', apng)).toBe(false);
  });
});

describe('hasExif', () => {
  it('finds an EXIF block before the scan starts', () => {
    const exif = bytes([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08], 'Exif', [0, 0, 0xff, 0xda]);
    const jfif = bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x08], 'JFIF', [0, 0, 0xff, 0xda]);
    expect(hasExif(exif)).toBe(true);
    expect(hasExif(jfif)).toBe(false);
    expect(hasExif(bytes('not a jpeg'))).toBe(false);
  });
});
