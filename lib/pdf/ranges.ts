import { fail } from '@/lib/registry/shared';

/**
 * Page ranges as people type them: `1-3, 5, 8-` — counted from 1, a missing end
 * meaning the last page and a missing start the first.
 *
 * Returns each comma-separated part as its own list of 0-based page indices,
 * which is what Split needs; `pageSet` flattens them for tools that only need
 * to know which pages.
 */
export function parseRanges(text: string, pageCount: number): number[][] {
  const parts = text
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) fail('Type the pages to use, like 1-3, 5.');

  return parts.map((part) => {
    const match = /^(\d*)\s*(?:[-–—]\s*(\d*))?$/.exec(part);
    if (!match || (match[1] === '' && match[2] === undefined)) {
      fail(`"${part}" is not a page or a range of pages. Write them like 1-3, 5.`);
    }
    const isRange = match[2] !== undefined;
    const first = match[1] === '' ? 1 : Number(match[1]);
    const last = isRange ? (match[2] === '' ? pageCount : Number(match[2])) : first;

    for (const n of [first, last]) {
      if (n < 1 || n > pageCount) {
        fail(
          pageCount === 1
            ? `There is no page ${n}: this PDF has 1 page.`
            : `There is no page ${n}: this PDF has ${pageCount} pages.`,
        );
      }
    }
    if (first > last) fail(`${part} runs backwards. Write the lower page first.`);

    return Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i);
  });
}

/** Which pages a range selects, in page order; every page when it is empty. */
export function pageSet(text: string, pageCount: number): Set<number> {
  if (text.trim() === '') return new Set(Array.from({ length: pageCount }, (_, i) => i));
  return new Set(parseRanges(text, pageCount).flat());
}

/** How a list of page indices reads in a file name: `3`, `1-4`, `1-2-7`. */
export function rangeLabel(pages: readonly number[]): string {
  if (pages.length === 1) return String(pages[0]! + 1);
  const consecutive = pages.every((p, i) => i === 0 || p === pages[i - 1]! + 1);
  if (consecutive) return `${pages[0]! + 1}-${pages.at(-1)! + 1}`;
  return pages.map((p) => p + 1).join('-');
}
