import { describe, expect, it } from 'vitest';
import { fill, seeded, solid } from '@/test/scan/scene';
import {
  convexHull,
  findPage,
  fourCorners,
  orderCorners,
  otsu,
  polygonArea,
} from './detect';
import type { Point, Quad } from './types';

const W = 800;
const H = 600;

/** A desk with a sheet of paper on it, the sheet's corners in pixels. */
function photo(corners: Point[], desk: [number, number, number] = [70, 60, 55]) {
  const raster = solid(W, H, desk);
  fill(raster, corners, () => [236, 233, 226]);
  return raster;
}

function expectNear(found: Quad | undefined, corners: Point[], tolerance = 0.015) {
  expect(found).toBeDefined();
  found!.forEach((p, i) => {
    expect(Math.abs(p.x - corners[i]!.x / W)).toBeLessThan(tolerance);
    expect(Math.abs(p.y - corners[i]!.y / H)).toBeLessThan(tolerance);
  });
}

describe('findPage', () => {
  it('finds a sheet shot straight on', () => {
    const corners = [
      { x: 150, y: 80 },
      { x: 650, y: 80 },
      { x: 650, y: 540 },
      { x: 150, y: 540 },
    ];
    expectNear(findPage(photo(corners)), corners);
  });

  it('finds a sheet shot at an angle, corners in reading order', () => {
    const corners = [
      { x: 220, y: 70 },
      { x: 610, y: 110 },
      { x: 700, y: 560 },
      { x: 90, y: 520 },
    ];
    expectNear(findPage(photo(corners)), corners);
  });

  it('finds a sheet turned well past forty-five degrees', () => {
    // Top left is whichever corner is nearest the photo's top left.
    const corners = [
      { x: 410, y: 60 },
      { x: 660, y: 300 },
      { x: 420, y: 550 },
      { x: 170, y: 330 },
    ];
    const found = findPage(photo(corners));
    expect(found).toBeDefined();
    const truth = orderCorners(corners);
    expectNear(found, truth);
  });

  it('is not put off by writing all over the page', () => {
    const corners = [
      { x: 120, y: 60 },
      { x: 680, y: 90 },
      { x: 660, y: 560 },
      { x: 140, y: 540 },
    ];
    const raster = photo(corners);
    const random = seeded(7);
    // Dark lines of "handwriting", well inside the page.
    for (let line = 0; line < 14; line += 1) {
      const y = 140 + line * 26;
      for (let x = 200; x < 600; x += 1) {
        if (random() < 0.35) continue;
        for (let t = 0; t < 3; t += 1) {
          const i = ((y + t) * W + x) * 4;
          raster.data[i] = 30;
          raster.data[i + 1] = 30;
          raster.data[i + 2] = 60;
        }
      }
    }
    expectNear(findPage(raster), corners);
  });

  // The same scene the browser check draws: a grained desk, paper shaded
  // towards the bottom, and lines of writing. Kept in step with
  // scripts/verify-scan.mjs, so its 2% target is proved here first.
  function deskScene(withPage: boolean) {
    const w = 600;
    const h = 800;
    const raster = solid(w, h, [59, 42, 32]);
    for (let y = 0; y < h; y += 1) {
      if (y % 7 >= 3) continue;
      const dim = 1 - (0.08 + 0.08 * Math.sin(y / 23));
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        raster.data[i] = raster.data[i]! * dim;
        raster.data[i + 1] = raster.data[i + 1]! * dim;
        raster.data[i + 2] = raster.data[i + 2]! * dim;
      }
    }
    const truth: Point[] = [
      { x: 0.24 * w, y: 0.14 * h },
      { x: 0.79 * w, y: 0.11 * h },
      { x: 0.88 * w, y: 0.86 * h },
      { x: 0.14 * w, y: 0.9 * h },
    ];
    if (withPage) {
      fill(raster, truth, (_x, y) => {
        const t = Math.min(1, Math.max(0, (y - 0.12 * h) / (0.78 * h)));
        const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
        return [mix(244, 207), mix(241, 202), mix(234, 192)];
      });
      for (let row = 1; row < 14; row += 1) {
        const t = row / 15;
        const left = {
          x: truth[0]!.x + (truth[3]!.x - truth[0]!.x) * t,
          y: truth[0]!.y + (truth[3]!.y - truth[0]!.y) * t,
        };
        const right = {
          x: truth[1]!.x + (truth[2]!.x - truth[1]!.x) * t,
          y: truth[1]!.y + (truth[2]!.y - truth[1]!.y) * t,
        };
        for (let s = 0.12; s < 0.85; s += 0.002) {
          const x = Math.round(left.x + (right.x - left.x) * s);
          const y = Math.round(
            left.y + (right.y - left.y) * s + 3 * Math.sin(s * 90 + row),
          );
          for (const dy of [0, 1]) {
            const i = ((y + dy) * w + x) * 4;
            raster.data[i] = 31;
            raster.data[i + 1] = 36;
            raster.data[i + 2] = 64;
          }
        }
      }
    }
    return { raster, truth, w, h };
  }

  it('finds the page in the browser check scene within 2%', () => {
    const { raster, truth, w, h } = deskScene(true);
    const found = findPage(raster);
    expect(found).toBeDefined();
    found!.forEach((p, i) => {
      expect(Math.abs(p.x - truth[i]!.x / w)).toBeLessThan(0.02);
      expect(Math.abs(p.y - truth[i]!.y / h)).toBeLessThan(0.02);
    });
  });

  it('finds no page on the bare desk from the browser check', () => {
    expect(findPage(deskScene(false).raster)).toBeUndefined();
  });

  it('gives up on a photo with no page in it', () => {
    const raster = solid(W, H, [0, 0, 0]);
    const random = seeded(3);
    for (let i = 0; i < raster.data.length; i += 4) {
      const v = 100 + random() * 60;
      raster.data[i] = v;
      raster.data[i + 1] = v;
      raster.data[i + 2] = v;
    }
    expect(findPage(raster)).toBeUndefined();
  });

  it('gives up on a plain photo', () => {
    expect(findPage(solid(W, H, [200, 200, 200]))).toBeUndefined();
  });

  it('gives up when the bright part is not page-shaped', () => {
    const raster = solid(W, H, [60, 60, 60]);
    // An L of light, like the corner of a lamp's glow.
    fill(
      raster,
      [
        { x: 100, y: 100 },
        { x: 700, y: 100 },
        { x: 700, y: 200 },
        { x: 100, y: 200 },
      ],
      () => [235, 235, 235],
    );
    fill(
      raster,
      [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
        { x: 200, y: 550 },
        { x: 100, y: 550 },
      ],
      () => [235, 235, 235],
    );
    expect(findPage(raster)).toBeUndefined();
  });
});

describe('the pieces', () => {
  it('otsu splits two values cleanly', () => {
    const values = new Float32Array([10, 10, 10, 200, 200, 200]);
    const { threshold, separation } = otsu(values);
    expect(threshold).toBeGreaterThan(10);
    expect(threshold).toBeLessThan(200);
    expect(separation).toBeCloseTo(1, 5);
  });

  it('pares a rounded rectangle down to its four corners', () => {
    const points: Point[] = [];
    for (let i = 0; i <= 40; i += 1) {
      points.push({ x: i * 10, y: 0 }, { x: i * 10, y: 300 });
    }
    for (let i = 0; i <= 30; i += 1)
      points.push({ x: 0, y: i * 10 }, { x: 400, y: i * 10 });
    // Clip the corners slightly, as a blurred page's are.
    const hull = convexHull(points.filter((p) => !(p.x < 3 && p.y < 3)));
    const four = orderCorners(fourCorners(hull));
    expect(four).toHaveLength(4);
    expect(polygonArea(four)).toBeGreaterThan(400 * 300 * 0.98);
    expect(four[0]!.x + four[0]!.y).toBeLessThan(15);
    expect(four[2]).toEqual({ x: 400, y: 300 });
  });
});
