import { describe, expect, it } from 'vitest';
import { INSET_QUAD } from './types';
import { WHOLE, isConvex, moveCorner } from './quad';

describe('corners', () => {
  it('knows a page from a fold', () => {
    expect(isConvex(WHOLE)).toBe(true);
    expect(isConvex(INSET_QUAD)).toBe(true);
    // Top right dragged past the bottom left: a bow tie.
    expect(isConvex([WHOLE[0], { x: 0.1, y: 1 }, WHOLE[2], WHOLE[3]])).toBe(false);
    // Corners given anticlockwise.
    expect(isConvex([WHOLE[0], WHOLE[3], WHOLE[2], WHOLE[1]])).toBe(false);
  });

  it('moves a corner and keeps it in the photo', () => {
    const moved = moveCorner(INSET_QUAD, 1, { x: 1.4, y: -0.2 });
    expect(moved[1]).toEqual({ x: 1, y: 0 });
    expect(moved[0]).toEqual(INSET_QUAD[0]);
  });

  it('refuses a move that would fold the page', () => {
    expect(moveCorner(INSET_QUAD, 0, { x: 0.99, y: 0.99 })).toBe(INSET_QUAD);
  });
});
