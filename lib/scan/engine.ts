/// <reference lib="webworker" />

import { assemble, stemOf, type PreparedPage } from '@/lib/images/assemble';
import { layoutPage } from '@/lib/images/layout';
import { changed } from '@/lib/registry/shared';
import type { ConversionResult, ProgressFn, Warning } from '@/lib/registry/types';
import { applyFilter } from './filters';
import { encode, readUpright } from './raster';
import type { ScanPageRequest, ScanSettings } from './types';
import { flatSize, toPixels, warp } from './warp';

/**
 * The most pixels a photo is opened at. Above it the photo is scaled down
 * first: the flattened page cannot use more detail than it keeps, and a
 * 48-megapixel phone shot opened whole is 190 MB before anything is done to it.
 */
export const MAX_SOURCE_PIXELS = 16_000_000;

/** The most pixels a flattened page keeps. 12 MP is A4 at about 340 dpi. */
export const MAX_PAGE_PIXELS = 12_000_000;

/**
 * The scanning session's pages into one PDF.
 *
 * One photo at a time: open, flatten, filter, encode, release. The peak is one
 * photo and one page, however long the session ran.
 */
export async function scanToPdf(
  requests: readonly ScanPageRequest[],
  settings: ScanSettings,
  onProgress?: ProgressFn,
  today: Date = new Date(),
): Promise<ConversionResult> {
  const warnings: Warning[] = [];
  const pages: PreparedPage[] = [];
  let reduced = 0;

  for (const [index, request] of requests.entries()) {
    onProgress?.({ phase: 'reading', unit: 'page', done: index, total: requests.length });
    const { raster, fullWidth, fullHeight } = await readUpright(
      request.file,
      request.file.name,
      MAX_SOURCE_PIXELS,
    );
    if (fullWidth * fullHeight > MAX_SOURCE_PIXELS) reduced += 1;

    const corners = toPixels(request.quad, raster.width, raster.height);
    const size = flatSize(corners, MAX_PAGE_PIXELS);
    const flat = warp(raster, corners, size.width, size.height);
    applyFilter(flat, request.filter);

    const type = request.filter === 'document' ? 'png' : 'jpg';
    const bytes = new Uint8Array(await (await encode(flat, type)).arrayBuffer());
    const layout = layoutPage(flat.width, flat.height, {
      size: settings.size,
      orientation: 'auto',
      margin: settings.margin,
      fit: 'contain',
      output: 'combined',
    });
    pages.push({ bytes, type, layout, stem: stemOf(request.file.name) });
  }

  onProgress?.({ phase: 'writing' });

  if (reduced > 0) {
    warnings.push(
      changed(
        reduced === 1
          ? 'One photo was larger than 16 megapixels and was scaled to that before flattening, which keeps every detail a printed page can show.'
          : `${reduced} photos were larger than 16 megapixels and were scaled to that before flattening, which keeps every detail a printed page can show.`,
      ),
    );
  }

  const files = await assemble(pages, 'combined', scanFilename(today));
  return { files, warnings };
}

/** "scan-2026-12-11.pdf", in the person's own time zone. */
export function scanFilename(today: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `scan-${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}.pdf`;
}
