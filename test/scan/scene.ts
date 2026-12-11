import type { Point, Raster } from '@/lib/scan/types';

/** True when p is inside the convex polygon, corners given clockwise on screen. */
export function inside(p: Point, polygon: readonly Point[]): boolean {
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0) return false;
  }
  return true;
}

export function solid(
  width: number,
  height: number,
  rgb: [number, number, number],
): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 255;
  }
  return { data, width, height };
}

/** Paints each pixel whose centre is inside the polygon. */
export function fill(
  raster: Raster,
  polygon: readonly Point[],
  colour: (x: number, y: number) => [number, number, number],
) {
  const { data, width, height } = raster;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!inside({ x: x + 0.5, y: y + 0.5 }, polygon)) continue;
      const [r, g, b] = colour(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
}

export function pixel(raster: Raster, x: number, y: number): [number, number, number] {
  const i = (Math.round(y) * raster.width + Math.round(x)) * 4;
  return [raster.data[i]!, raster.data[i + 1]!, raster.data[i + 2]!];
}

/** A seeded generator, so a noisy test is the same noise every run. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
