/**
 * The photo the scan checks use: a tilted page on a dark desk, drawn in the
 * browser's own canvas so its true corners are known. Shared by
 * verify-scan.mjs and screenshots.mjs, and copied in lib/scan/detect.test.ts,
 * so a change here belongs there too.
 */
// The page's true corners, as fractions of the photo: top left, top right,
// bottom right, bottom left. Tilted and narrower at the top, as a phone held
// over a desk sees it.
export const PHOTO = { width: 1200, height: 1600 };
export const TRUE_CORNERS = [
  [0.24, 0.14],
  [0.79, 0.11],
  [0.88, 0.86],
  [0.14, 0.9],
];

/** Draws the scene in the page's canvas and returns it as a JPEG. */
export async function drawPhoto(page, withPage) {
  const dataUrl = await page.evaluate(
    ({ width, height, corners, withPage }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext('2d');
      // A dark wooden desk, with some grain so it is not a flat colour.
      g.fillStyle = '#3b2a20';
      g.fillRect(0, 0, width, height);
      for (let y = 0; y < height; y += 7) {
        g.fillStyle = `rgba(0,0,0,${0.08 + 0.08 * Math.sin(y / 23)})`;
        g.fillRect(0, y, width, 3);
      }
      if (withPage) {
        const p = corners.map(([x, y]) => [x * width, y * height]);
        g.beginPath();
        g.moveTo(p[0][0], p[0][1]);
        for (const [x, y] of p.slice(1)) g.lineTo(x, y);
        g.closePath();
        // Paper, a little darker towards the bottom as if shaded by a hand.
        const shade = g.createLinearGradient(0, p[0][1], 0, p[3][1]);
        shade.addColorStop(0, '#f4f1ea');
        shade.addColorStop(1, '#cfcac0');
        g.fillStyle = shade;
        g.fill();
        // Lines of handwriting: short dark strokes along the page.
        const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        g.strokeStyle = '#1f2440';
        g.lineWidth = 3;
        for (let row = 1; row < 14; row += 1) {
          const t = row / 15;
          const left = lerp(p[0], p[3], t);
          const right = lerp(p[1], p[2], t);
          g.beginPath();
          for (let s = 0.12; s < 0.85; s += 0.04) {
            const [x, y] = lerp(left, right, s);
            g.lineTo(x, y + 6 * Math.sin(s * 90 + row));
          }
          g.stroke();
        }
      }
      return canvas.toDataURL('image/jpeg', 0.92);
    },
    { ...PHOTO, corners: TRUE_CORNERS, withPage },
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}
