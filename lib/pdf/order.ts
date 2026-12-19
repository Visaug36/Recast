/** Page order for print layouts, with no PDF library: the page shows it too. */

/**
 * The page order of a saddle-stitched booklet of `count` pages, padded with
 * blanks (`null`) to a multiple of four: for each sheet, the front's left
 * and right halves, then the back's.
 */
export function bookletOrder(count: number): (number | null)[][] {
  const total = Math.max(4, Math.ceil(count / 4) * 4);
  const at = (i: number) => (i < count ? i : null);
  const sides: (number | null)[][] = [];
  for (let s = 0; s < total / 4; s++) {
    sides.push([at(total - 1 - 2 * s), at(2 * s)]);
    sides.push([at(2 * s + 1), at(total - 2 - 2 * s)]);
  }
  return sides;
}
