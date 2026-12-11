/**
 * A page of known English sentences, drawn in the browser's own canvas, for
 * the OCR checks: what the reader should find is known word for word.
 */

export const LINES = [
  'The quick brown fox jumps over the lazy dog.',
  'Pack my box with five dozen liquor jugs.',
  'Recast reads this page without sending it anywhere.',
];
export const WORDS = LINES.join(' ').split(/\s+/);

/** Draws the sentences black on white at about 300 DPI, as a PNG. */
export async function drawPage(page) {
  const data = await page.evaluate(async (lines) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1700;
    canvas.height = 1100;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    ctx.font = '50px "Times New Roman", Times, serif';
    lines.forEach((line, i) => ctx.fillText(line, 120, 220 + i * 110));
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, LINES);
  return Buffer.from(data);
}

/** How many of the known words a text has, ignoring case and punctuation. */
export function found(text) {
  const have = new Set(
    text
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean),
  );
  const want = WORDS.map((w) => w.toLowerCase().replace(/[^a-z]/g, ''));
  return want.filter((w) => have.has(w)).length / want.length;
}
