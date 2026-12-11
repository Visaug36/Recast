import { describe, expect, it } from 'vitest';
import {
  ASPECTS,
  MIN_CROP,
  apply,
  cropPixels,
  editedFrame,
  fitAspect,
  isUntouched,
  moveRect,
  orientedRatio,
  resizeRect,
  straightenScale,
  turnedSize,
} from './geometry';
import { movePage, duplicatePage, removePage } from './pages';
import { NO_EDIT, type PageEdit } from './types';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('turning and flipping', () => {
  it('swaps the sides on an odd number of quarter turns', () => {
    expect(turnedSize(400, 300, 0)).toEqual({ width: 400, height: 300 });
    expect(turnedSize(400, 300, 1)).toEqual({ width: 300, height: 400 });
    expect(turnedSize(400, 300, 2)).toEqual({ width: 400, height: 300 });
    expect(turnedSize(400, 300, 3)).toEqual({ width: 300, height: 400 });
  });

  it('leaves the picture where it is when nothing is edited', () => {
    const { matrix } = editedFrame(400, 300, NO_EDIT);
    expect(matrix).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('puts the top-left corner at the top right after a clockwise turn', () => {
    const { width, height, matrix } = editedFrame(400, 300, { ...NO_EDIT, turns: 1 });
    expect([width, height]).toEqual([300, 400]);
    const corner = apply(matrix, 0, 0);
    close(corner.x, 300);
    close(corner.y, 0);
  });

  it('flips left-right as the picture is seen, whichever way it is turned', () => {
    const turned: PageEdit = { ...NO_EDIT, turns: 1 };
    const flipped: PageEdit = { ...turned, flipH: true };
    const a = apply(editedFrame(400, 300, turned).matrix, 0, 0);
    const b = apply(editedFrame(400, 300, flipped).matrix, 0, 0);
    close(b.x, 300 - a.x);
    close(b.y, a.y);
  });

  it('keeps every corner of a straightened frame covered by the picture', () => {
    for (const degrees of [-30, -7, 3, 12, 45]) {
      const edit: PageEdit = { ...NO_EDIT, straighten: degrees };
      const { width, height, matrix } = editedFrame(400, 300, edit);
      // Invert by solving for each frame corner in source space.
      const [a, b, c, d, e, f] = matrix;
      const det = a * d - b * c;
      for (const [x, y] of [
        [0, 0],
        [width, 0],
        [0, height],
        [width, height],
      ] as const) {
        const sx = (d * (x - e) - c * (y - f)) / det;
        const sy = (-b * (x - e) + a * (y - f)) / det;
        expect(sx, `${degrees}°`).toBeGreaterThanOrEqual(-1e-6);
        expect(sy, `${degrees}°`).toBeGreaterThanOrEqual(-1e-6);
        expect(sx, `${degrees}°`).toBeLessThanOrEqual(400 + 1e-6);
        expect(sy, `${degrees}°`).toBeLessThanOrEqual(300 + 1e-6);
      }
    }
  });

  it('zooms only as far as the angle needs', () => {
    expect(straightenScale(400, 300, 0)).toBe(1);
    expect(straightenScale(400, 300, 10)).toBeGreaterThan(1);
    expect(straightenScale(400, 300, 10)).toBe(straightenScale(400, 300, -10));
  });
});

describe('the crop', () => {
  it('is whole pixels that never leave the frame', () => {
    expect(cropPixels({ x: 0, y: 0, w: 1, h: 1 }, 400, 300)).toEqual({
      x: 0,
      y: 0,
      w: 400,
      h: 300,
    });
    expect(cropPixels({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 }, 400, 300)).toEqual({
      x: 100,
      y: 150,
      w: 200,
      h: 150,
    });
    expect(
      cropPixels({ x: 0.999, y: 0.999, w: 0.5, h: 0.5 }, 400, 300).w,
    ).toBeGreaterThanOrEqual(1);
  });

  it('fits each preset as the largest centred rectangle, turned to suit the picture', () => {
    for (const aspect of ASPECTS) {
      if (aspect.ratio === null) continue;
      for (const [w, h] of [
        [400, 300],
        [300, 400],
      ] as const) {
        const ratio = orientedRatio(aspect.ratio, w, h);
        const rect = fitAspect(ratio, w, h);
        close((rect.w * w) / (rect.h * h), ratio);
        expect(Math.max(rect.w, rect.h)).toBeCloseTo(1, 6);
        close(rect.x + rect.w / 2, 0.5);
        close(rect.y + rect.h / 2, 0.5);
      }
    }
  });

  it('stops at the edge when moved', () => {
    const rect = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
    expect(moveRect(rect, 1, 1)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(moveRect(rect, -1, -1)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
  });

  it('keeps the opposite corner pinned on a free resize', () => {
    const rect = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
    const next = resizeRect(rect, 'se', 0.1, -0.1, null);
    close(next.x, 0.2);
    close(next.y, 0.2);
    close(next.w, 0.6);
    close(next.h, 0.4);
  });

  it('never shrinks below the minimum or grows past the picture', () => {
    const rect = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
    expect(resizeRect(rect, 'se', -1, -1, null).w).toBeCloseTo(MIN_CROP, 6);
    const big = resizeRect(rect, 'nw', -1, -1, null);
    expect(big.x).toBe(0);
    expect(big.y).toBe(0);
  });

  it('holds a locked ratio through every handle, in pixels', () => {
    const ratio = 4 / 3;
    for (const handle of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const) {
      const start = fitAspect(ratio, 400, 300);
      const small = {
        x: start.x + 0.2,
        y: start.y + 0.2,
        w: start.w * 0.5,
        h: start.h * 0.5,
      };
      const next = resizeRect(small, handle, 0.05, 0.05, ratio, 400, 300);
      close((next.w * 400) / (next.h * 300), ratio);
      expect(next.x).toBeGreaterThanOrEqual(-1e-9);
      expect(next.y).toBeGreaterThanOrEqual(-1e-9);
      expect(next.x + next.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(next.y + next.h).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('knows an untouched edit', () => {
    expect(isUntouched(NO_EDIT)).toBe(true);
    expect(isUntouched({ ...NO_EDIT, flipV: true })).toBe(false);
    expect(isUntouched({ ...NO_EDIT, crop: { x: 0, y: 0, w: 0.9, h: 1 } })).toBe(false);
  });
});

describe('the page strip', () => {
  it('moves a page to where it is dropped', () => {
    expect(movePage(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(movePage(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(movePage(['a', 'b'], 1, 9)).toEqual(['a', 'b']);
  });

  it('puts a duplicate straight after its original', () => {
    expect(duplicatePage(['a', 'b'], 0, (x) => `${x}2`)).toEqual(['a', 'a2', 'b']);
  });

  it('removes only the page asked for', () => {
    expect(removePage(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
  });
});
