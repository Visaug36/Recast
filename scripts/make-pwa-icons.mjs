/**
 * The two icons an installed Recast needs and the favicon set does not have:
 * a 192px icon for Android's launcher, and a 512px "maskable" one whose mark
 * sits inside the circle a phone may crop the tile to.
 *
 * `pnpm icons` draws the favicon set with Chromium. This container has no
 * browser, so these two are drawn here: the same staff, from the same numbers,
 * filled by testing each pixel against the shapes with 8×8 samples per pixel.
 * The shapes are three primitives (a rounded tile, a rounded shaft, a
 * diamond), which is why that is enough. `pnpm icons` draws both again with
 * Chromium whenever it is run, so the two routes agree from then on.
 *
 * Run with `node scripts/make-pwa-icons.mjs`.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const PLUM = [0x5b, 0x1d, 0x8e];
const CUT = [0xf6, 0xf0, 0xfc];
const TILT = (12 * Math.PI) / 180;
const PIVOT = { x: 32, y: 30 };

/** Inside a rounded rectangle, in the 64-unit drawing. */
function inRoundRect(x, y, rx0, ry0, w, h, r) {
  if (x < rx0 || y < ry0 || x > rx0 + w || y > ry0 + h) return false;
  const cx = Math.min(Math.max(x, rx0 + r), rx0 + w - r);
  const cy = Math.min(Math.max(y, ry0 + r), ry0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** Inside the staff: undo the tilt, then test the shaft and the diamond. */
function inMark(x, y) {
  const dx = x - PIVOT.x;
  const dy = y - PIVOT.y;
  const ux = PIVOT.x + dx * Math.cos(-TILT) - dy * Math.sin(-TILT);
  const uy = PIVOT.y + dx * Math.sin(-TILT) + dy * Math.cos(-TILT);
  if (inRoundRect(ux, uy, 28.5, 24, 7, 34, 1.5)) return true;
  // The diamond M32 3 44 15 32 27 20 15: |x-32| + |y-15| <= 12.
  return Math.abs(ux - 32) + Math.abs(uy - 15) <= 12;
}

/**
 * One icon. `maskable` fills the whole square with plum (a launcher supplies
 * its own corners) and shrinks the mark to 70% so it stays inside the safe
 * circle, whose radius is 40% of the side.
 */
function draw(size, { maskable }) {
  const S = 8;
  const px = new Uint8Array(size * size * 4);
  const scale = maskable ? 0.7 : 1;
  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      let tile = 0;
      let mark = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          // The pixel's sample, in 64 units.
          const fx = ((pxi + (sx + 0.5) / S) / size) * 64;
          const fy = ((py + (sy + 0.5) / S) / size) * 64;
          const onTile = maskable ? true : inRoundRect(fx, fy, 0, 0, 64, 64, 12);
          if (!onTile) continue;
          tile++;
          // The mark is drawn about the tile's centre at `scale`.
          const mx = 32 + (fx - 32) / scale;
          const my = 32 + (fy - 32) / scale;
          if (inMark(mx, my)) mark++;
        }
      }
      const n = S * S;
      const i = (py * size + pxi) * 4;
      const a = tile / n;
      if (a === 0) continue;
      const m = mark / tile;
      for (let c = 0; c < 3; c++) px[i + c] = Math.round(PLUM[c] * (1 - m) + CUT[c] * m);
      px[i + 3] = Math.round(a * 255);
    }
  }
  return png(size, size, px);
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [name, size, maskable] of [
  ['icon-192.png', 192, false],
  ['icon-maskable-512.png', 512, true],
]) {
  const bytes = draw(size, { maskable });
  writeFileSync(join(root, 'public', name), bytes);
  console.log(`${name} — ${bytes.length} bytes`);
}
