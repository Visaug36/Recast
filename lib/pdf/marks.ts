import type { Box, Mark } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The extent a mark's points cover, in fractions of the page. */
function extent(mark: Mark): { x0: number; y0: number; x1: number; y1: number } {
  const boxes = (list: readonly Box[]) => ({
    x0: Math.min(...list.map((b) => b.x)),
    y0: Math.min(...list.map((b) => b.y)),
    x1: Math.max(...list.map((b) => b.x + b.w)),
    y1: Math.max(...list.map((b) => b.y + b.h)),
  });
  switch (mark.kind) {
    case 'text':
    case 'image':
      return boxes([mark.box]);
    case 'note':
      return { x0: mark.at.x, y0: mark.at.y, x1: mark.at.x + 0.03, y1: mark.at.y + 0.03 };
    case 'ink': {
      const all = mark.paths.flat();
      return {
        x0: Math.min(...all.map((p) => p.x)),
        y0: Math.min(...all.map((p) => p.y)),
        x1: Math.max(...all.map((p) => p.x)),
        y1: Math.max(...all.map((p) => p.y)),
      };
    }
    default:
      return boxes(mark.quads);
  }
}

/**
 * Moves a mark by a step in fractions of the page, as one piece. The step is
 * shortened so the whole mark stays on the page; each point is never clamped
 * on its own, which squashed a drawing flat against the edge and shifted the
 * lines of a highlight by different amounts.
 */
export function moved(mark: Mark, dx: number, dy: number): Mark {
  const e = extent(mark);
  const sx = clamp(dx, -e.x0, 1 - e.x1);
  const sy = clamp(dy, -e.y0, 1 - e.y1);
  const box = (b: Box): Box => ({ ...b, x: b.x + sx, y: b.y + sy });
  switch (mark.kind) {
    case 'text':
    case 'image':
      return { ...mark, box: box(mark.box) };
    case 'note':
      return { ...mark, at: { x: mark.at.x + sx, y: mark.at.y + sy } };
    case 'ink':
      return {
        ...mark,
        paths: mark.paths.map((path) => path.map((p) => ({ x: p.x + sx, y: p.y + sy }))),
      };
    default:
      return { ...mark, quads: mark.quads.map(box) };
  }
}
