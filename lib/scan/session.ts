/// <reference lib="webworker" />

import { findPage } from './detect';
import { applyFilter } from './filters';
import { encode, readUpright } from './raster';
import type { Quad, ScanDetection, ScanFilter } from './types';
import { flatSize, toPixels, warp } from './warp';

/** The working copy's long side. Enough to place corners on a phone screen, small enough to redraw fast. */
export const WORKING_SIZE = 1400;

/** How big a preview comes out. About a megapixel, sharp on any screen it is shown on. */
export const PREVIEW_PIXELS = 1_000_000;

/**
 * Looks for the page in a newly added photo and makes the small copy the
 * screen edits on. The copy is a JPEG blob rather than pixels because it goes
 * to the page and back for every preview, and a blob crosses for free.
 */
export async function detectScan(file: File): Promise<ScanDetection> {
  const { raster, fullWidth, fullHeight } = await readUpright(
    file,
    file.name,
    WORKING_SIZE * WORKING_SIZE,
  );
  const quad = findPage(raster);
  const working = await encode(raster, 'jpg', 0.85);
  return { quad, working, width: fullWidth, height: fullHeight };
}

/** The flattened, filtered page at preview size, from the working copy. */
export async function previewScan(
  working: Blob,
  quad: Quad,
  filter: ScanFilter,
): Promise<Blob> {
  const { raster } = await readUpright(working, 'preview', WORKING_SIZE * WORKING_SIZE);
  const corners = toPixels(quad, raster.width, raster.height);
  const size = flatSize(corners, PREVIEW_PIXELS);
  const flat = warp(raster, corners, size.width, size.height);
  applyFilter(flat, filter);
  return encode(flat, 'jpg', 0.85);
}
