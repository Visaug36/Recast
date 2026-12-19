import type { Word } from './types';

/** One run of text as pdf.js gives it, measured on the page as shown. */
export interface TextRun {
  text: string;
  /** The start of its baseline, in points from the top left of the shown page. */
  x: number;
  y: number;
  /** The type size, in points. */
  size: number;
  /** Which way the baseline runs, in radians; 0 is left to right. */
  angle: number;
  /** The run's length along its baseline, in points. */
  width: number;
}

/**
 * Cuts each run into words and puts a box round each, in fractions of the
 * shown page.
 *
 * pdf.js knows where a run starts and how long it is, not where each letter
 * falls, so a word's share of the run is its share of the letters. On
 * ordinary text that lands within a letter of the truth, which is all a
 * highlight needs. Runs that are not left to right (rotated labels, vertical
 * text) are left out: a highlight across them would be a guess.
 */
export function splitWords(
  runs: readonly TextRun[],
  width: number,
  height: number,
): Word[] {
  const words: Word[] = [];
  if (!(width > 0) || !(height > 0)) return words;
  for (const run of runs) {
    if (Math.abs(run.angle) > 0.05 || !(run.size > 0) || !(run.width > 0)) continue;
    const letters = [...run.text];
    const each = run.width / Math.max(1, letters.length);
    const top = run.y - run.size * 0.82;
    const bottom = run.y + run.size * 0.22;
    let i = 0;
    while (i < letters.length) {
      while (i < letters.length && /\s/.test(letters[i]!)) i += 1;
      const start = i;
      while (i < letters.length && !/\s/.test(letters[i]!)) i += 1;
      if (i === start) continue;
      const x0 = run.x + start * each;
      const x1 = run.x + i * each;
      words.push({
        text: letters.slice(start, i).join(''),
        x: x0 / width,
        y: top / height,
        w: (x1 - x0) / width,
        h: (bottom - top) / height,
      });
    }
  }
  return words;
}

/** Words grouped into lines and put in reading order, top to bottom, left to right. */
export function readingOrder(words: readonly Word[]): Word[] {
  const sorted = [...words].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const lines: Word[][] = [];
  for (const word of sorted) {
    const mid = word.y + word.h / 2;
    const line = lines.at(-1);
    const ref = line?.[0];
    if (
      line &&
      ref &&
      Math.abs(mid - (ref.y + ref.h / 2)) < Math.max(ref.h, word.h) * 0.5
    ) {
      line.push(word);
    } else {
      lines.push([word]);
    }
  }
  return lines.flatMap((line) => line.sort((a, b) => a.x - b.x));
}

/** The word nearest a point, by distance to its box. */
export function nearestWord(
  words: readonly Word[],
  x: number,
  y: number,
  aspect = 1,
): number {
  let best = -1;
  let bestDistance = Infinity;
  for (const [i, w] of words.entries()) {
    const dx = Math.max(w.x - x, 0, x - (w.x + w.w));
    const dy = Math.max(w.y - y, 0, y - (w.y + w.h)) / aspect;
    // A miss across lines counts for more than a miss along one.
    const d = dx * dx + dy * dy * 4;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}

/**
 * The words a drag from one point to another covers, the way a reader
 * selects text: everything in reading order between the word under the start
 * and the word under the end. Returned as one box per line, and the words.
 */
export function selectWords(
  ordered: readonly Word[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  aspect = 1,
): { boxes: { x: number; y: number; w: number; h: number }[]; text: string } {
  if (ordered.length === 0) return { boxes: [], text: '' };
  let a = nearestWord(ordered, from.x, from.y, aspect);
  let b = nearestWord(ordered, to.x, to.y, aspect);
  if (a > b) [a, b] = [b, a];
  const chosen = ordered.slice(a, b + 1);
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  let line: Word[] = [];
  const flush = () => {
    if (line.length === 0) return;
    const x0 = Math.min(...line.map((w) => w.x));
    const y0 = Math.min(...line.map((w) => w.y));
    const x1 = Math.max(...line.map((w) => w.x + w.w));
    const y1 = Math.max(...line.map((w) => w.y + w.h));
    boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    line = [];
  };
  for (const word of chosen) {
    const prev = line.at(-1);
    if (prev && Math.abs(word.y + word.h / 2 - (prev.y + prev.h / 2)) > prev.h * 0.5)
      flush();
    line.push(word);
  }
  flush();
  return { boxes, text: chosen.map((w) => w.text).join(' ') };
}
