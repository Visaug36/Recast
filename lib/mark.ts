/**
 * The Recast mark, v4: a page whose folded corner turns into a loop, the file
 * becoming another. One drawing on a 64-unit grid, used three ways:
 *
 * - `components/RecastMark.tsx` draws it inline in the header and the About
 *   section;
 * - `scripts/make-icons.mjs` writes it to `public/icon.svg` and rasterises the
 *   favicons and the installed-app icons from it;
 * - `components/FormatIcon.test.tsx` checks the two copies stay the same.
 *
 * These are the only colour literals outside `app/globals.css` and
 * `lib/theme.ts`, because a favicon written to disk cannot read a CSS variable.
 * They are the light theme's `--plum` and `--on-plum`.
 */
export const MARK_BRAND = '#793cbb';
export const MARK_ON_BRAND = '#fdfbff';
/** The installed-app tile behind the mark: the light theme's `--plum-wash`. */
export const MARK_TILE = '#f6f0ff';

/** The page, with its top-right corner cut for the fold. */
export const MARK_PAGE =
  'M16 8h22l14 14v26a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8z';
/** The folded-over corner, filled faint so it reads as the back of the page. */
export const MARK_FOLD = 'M38 8v10a4 4 0 0 0 4 4h10z';
/** The loop, three quarters of a turn. */
export const MARK_LOOP = 'M22 41a10 10 0 1 1 17.2-7';
/** The loop's arrowhead. */
export const MARK_HEAD = 'M34 31l5.6 3.2L42.8 28';

/** The mark's shapes, as SVG elements on the 64-unit grid. */
export function markShapes(): string {
  return [
    `<path d="${MARK_PAGE}" fill="${MARK_BRAND}"/>`,
    `<path d="${MARK_FOLD}" fill="${MARK_ON_BRAND}" opacity=".45"/>`,
    `<path d="${MARK_LOOP}" fill="none" stroke="${MARK_ON_BRAND}" stroke-width="4.4" stroke-linecap="round"/>`,
    `<path d="${MARK_HEAD}" fill="none" stroke="${MARK_ON_BRAND}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  ].join('');
}

/**
 * A whole SVG file.
 *
 * `tile` puts the mark on a full-bleed square of `MARK_TILE`, scaled to
 * `scale` of the square, which is what a home screen or a launcher needs: they
 * want an opaque square and crop it themselves. Without it the mark stands on
 * a transparent background, which is right for a browser tab.
 */
export function markSvg({ size = 64, tile = false, scale = 1 } = {}): string {
  const inner = markShapes();
  if (!tile) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">${inner}</svg>`;
  }
  const offset = (64 - 64 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" fill="${MARK_TILE}"/><g transform="translate(${offset} ${offset}) scale(${scale})">${inner}</g></svg>`;
}
