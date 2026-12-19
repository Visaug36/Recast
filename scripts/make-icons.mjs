/**
 * Writes the favicon and every installed-app icon from the one drawing in
 * `lib/mark.ts`.
 *
 * - `icon.svg`, `icon-16.png`, `icon-32.png`: the mark alone on a transparent
 *   background, for a browser tab.
 * - `icon-180.png` (iPhone home screen), `icon-192.png` and `icon-512.png`
 *   (Android launcher, install prompt): the mark on an opaque lilac square,
 *   because a home screen wants a full tile and rounds it itself.
 * - `icon-maskable-512.png`: the same tile with the mark small enough to stay
 *   inside the circle a phone may crop it to (the safe zone is the middle 80%).
 *
 * Run with `pnpm icons`. Chromium rasterises, because the thing being judged is
 * how a browser rasterises it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { markSvg } from '../lib/mark.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public');

/** Every PNG: its name, its size, and how the mark sits in it. */
export const ICONS = [
  { name: 'icon-16.png', size: 16, tile: false, scale: 1 },
  { name: 'icon-32.png', size: 32, tile: false, scale: 1 },
  { name: 'icon-180.png', size: 180, tile: true, scale: 0.7 },
  { name: 'icon-192.png', size: 192, tile: true, scale: 0.7 },
  { name: 'icon-512.png', size: 512, tile: true, scale: 0.7 },
  { name: 'icon-maskable-512.png', size: 512, tile: true, scale: 0.56 },
];

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'icon.svg'), `${markSvg()}\n`);
  console.log('icon.svg');

  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const icon of ICONS) {
    await page.setViewportSize({ width: icon.size, height: icon.size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${markSvg(icon)}</body></html>`,
    );
    const bytes = await page.screenshot({ omitBackground: true });
    writeFileSync(join(out, icon.name), bytes);
    console.log(`${icon.name}: ${bytes.length} bytes`);
  }
  await browser.close();
}
