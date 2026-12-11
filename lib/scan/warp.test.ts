import { describe, expect, it } from 'vitest';
import { fill, pixel, solid } from '@/test/scan/scene';
import { flatSize, homography, project, toPixels, warp } from './warp';
import type { Point, Quad } from './types';

describe('homography', () => {
  it('sends each corner to its partner', () => {
    const from = [
      { x: 10, y: 20 },
      { x: 300, y: 5 },
      { x: 320, y: 260 },
      { x: 0, y: 240 },
    ];
    const to = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 140 },
      { x: 0, y: 140 },
    ];
    const h = homography(from, to)!;
    from.forEach((p, i) => {
      const q = project(h, p.x, p.y);
      expect(q.x).toBeCloseTo(to[i]!.x, 6);
      expect(q.y).toBeCloseTo(to[i]!.y, 6);
    });
  });

  it('refuses corners where three line up', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 0, y: 5 },
    ];
    expect(
      homography(
        line,
        line.map((p) => ({ x: p.x + 1, y: p.y })),
      ),
    ).toBeUndefined();
  });
});

describe('flatSize', () => {
  it('takes the longer of each pair of edges', () => {
    const size = flatSize(
      [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 300, y: 500 },
        { x: 100, y: 500 },
      ],
      10_000_000,
    );
    expect(size).toMatchObject({ width: 400, height: 510, scale: 1 });
  });

  it('scales down past the pixel cap, keeping the shape', () => {
    const size = flatSize(
      [
        { x: 0, y: 0 },
        { x: 4000, y: 0 },
        { x: 4000, y: 3000 },
        { x: 0, y: 3000 },
      ],
      3_000_000,
    );
    expect(size.width * size.height).toBeLessThanOrEqual(3_000_000 + 4000);
    expect(size.width / size.height).toBeCloseTo(4 / 3, 2);
  });
});

describe('warp', () => {
  it('flattens a page shot at an angle, corners and all', () => {
    const W = 600;
    const H = 450;
    const corners: Point[] = [
      { x: 140, y: 60 },
      { x: 480, y: 90 },
      { x: 540, y: 420 },
      { x: 70, y: 380 },
    ];
    const photo = solid(W, H, [40, 40, 40]);
    // The page: white, with a coloured mark in each corner, drawn through the
    // same perspective the photo has, so flattening should square them up.
    const out = { width: 300, height: 400 };
    const toPhoto = homography(
      [
        { x: 0, y: 0 },
        { x: out.width, y: 0 },
        { x: out.width, y: out.height },
        { x: 0, y: out.height },
      ],
      corners,
    )!;
    const mark = (x0: number, y0: number) =>
      [
        { x: x0, y: y0 },
        { x: x0 + 40, y: y0 },
        { x: x0 + 40, y: y0 + 40 },
        { x: x0, y: y0 + 40 },
      ].map((p) => project(toPhoto, p.x, p.y));
    fill(photo, corners, () => [250, 250, 250]);
    fill(photo, mark(10, 10), () => [220, 30, 30]);
    fill(photo, mark(250, 10), () => [30, 180, 30]);
    fill(photo, mark(250, 350), () => [30, 30, 220]);

    const quad = corners.map((p) => ({ x: p.x / W, y: p.y / H })) as unknown as Quad;
    const flat = warp(photo, toPixels(quad, W, H), out.width, out.height);

    expect(flat.width).toBe(300);
    expect(flat.height).toBe(400);
    expect(pixel(flat, 30, 30)).toEqual([220, 30, 30]);
    expect(pixel(flat, 270, 30)).toEqual([30, 180, 30]);
    expect(pixel(flat, 270, 370)).toEqual([30, 30, 220]);
    // Bottom left was left white, and the desk is gone from every edge.
    expect(pixel(flat, 30, 370)).toEqual([250, 250, 250]);
    expect(pixel(flat, 150, 2)).toEqual([250, 250, 250]);
    expect(pixel(flat, 2, 200)).toEqual([250, 250, 250]);
    expect(pixel(flat, 297, 200)).toEqual([250, 250, 250]);
  });

  it('keeps an upright, uncropped photo the same', () => {
    const photo = solid(8, 6, [0, 0, 0]);
    for (let i = 0; i < photo.data.length; i += 4) photo.data[i] = (i / 4) * 5;
    const full: Point[] = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 6 },
      { x: 0, y: 6 },
    ];
    expect(Array.from(warp(photo, full, 8, 6).data)).toEqual(Array.from(photo.data));
  });
});
