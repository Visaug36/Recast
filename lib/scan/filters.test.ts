import { describe, expect, it } from 'vitest';
import { pixel, solid } from '@/test/scan/scene';
import { applyFilter, paperLevel } from './filters';
import type { Raster } from './types';

const W = 480;
const H = 640;

/**
 * A flattened page with a shadow falling across it: paper 235 on the left,
 * 120 on the right. Ink is a third of its paper's level, so it is darker than
 * its surroundings everywhere, but the shadowed paper is darker than the ink on
 * the bright side, which is what defeats a single threshold.
 */
function shadowedPage(): { page: Raster; ink: (x: number, y: number) => boolean } {
  const page = solid(W, H, [0, 0, 0]);
  const ink = (x: number, y: number) =>
    y % 40 >= 20 && y % 40 < 23 && x > 40 && x < W - 40;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const paper = 235 - (115 * x) / W;
      const value = ink(x, y) ? paper / 3 : paper;
      const i = (y * W + x) * 4;
      page.data[i] = value;
      page.data[i + 1] = value * 0.98;
      page.data[i + 2] = value * 0.94;
      page.data[i + 3] = 255;
    }
  }
  return { page, ink };
}

describe('document', () => {
  it('turns shadowed paper white and ink black', () => {
    const { page, ink } = shadowedPage();
    applyFilter(page, 'document');
    let paperWrong = 0;
    let inkWrong = 0;
    let paperCount = 0;
    let inkCount = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const [v] = pixel(page, x, y);
        if (ink(x, y)) {
          inkCount += 1;
          if (v > 30) inkWrong += 1;
        } else {
          paperCount += 1;
          if (v < 225) paperWrong += 1;
        }
      }
    }
    expect(paperWrong / paperCount).toBeLessThan(0.01);
    expect(inkWrong / inkCount).toBeLessThan(0.01);
  });

  it('comes out grey, red, green and blue all equal', () => {
    const { page } = shadowedPage();
    applyFilter(page, 'document');
    const [r, g, b] = pixel(page, 100, 21);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });
});

describe('enhance', () => {
  it('lifts the shadow and keeps the ink dark', () => {
    const { page, ink } = shadowedPage();
    applyFilter(page, 'enhance');
    // Paper on both sides of the shadow ends up near white.
    expect(pixel(page, 60, 5)[0]).toBeGreaterThan(235);
    expect(pixel(page, W - 60, 5)[0]).toBeGreaterThan(235);
    // Ink on both sides stays dark.
    expect(ink(60, 21) && pixel(page, 60, 21)[0]).toBeLessThan(80);
    expect(ink(W - 60, 21) && pixel(page, W - 60, 21)[0]).toBeLessThan(80);
  });

  it('keeps colour', () => {
    const page = solid(200, 200, [230, 230, 230]);
    for (let y = 90; y < 110; y += 1) {
      for (let x = 20; x < 180; x += 1) {
        const i = (y * 200 + x) * 4;
        page.data[i] = 200;
        page.data[i + 1] = 40;
        page.data[i + 2] = 40;
      }
    }
    applyFilter(page, 'enhance');
    const [r, g, b] = pixel(page, 100, 100);
    expect(r).toBeGreaterThan(g + 80);
    expect(r).toBeGreaterThan(b + 80);
  });
});

describe('grayscale and original', () => {
  it('grayscale makes every channel the same', () => {
    const page = solid(10, 10, [200, 100, 50]);
    applyFilter(page, 'grayscale');
    const [r, g, b] = pixel(page, 5, 5);
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(r).toBe(Math.round(0.299 * 200 + 0.587 * 100 + 0.114 * 50));
  });

  it('original changes nothing', () => {
    const page = solid(10, 10, [200, 100, 50]);
    const before = Array.from(page.data);
    applyFilter(page, 'original');
    expect(Array.from(page.data)).toEqual(before);
  });
});

describe('paperLevel', () => {
  it('reads paper, not ink, and follows a shadow', () => {
    const { page } = shadowedPage();
    const level = paperLevel(page);
    // Within a few levels of the true paper at both ends.
    expect(Math.abs(level(60, 21) - (235 - (115 * 60) / W))).toBeLessThan(12);
    expect(Math.abs(level(W - 60, 21) - (235 - (115 * (W - 60)) / W))).toBeLessThan(12);
  });
});
