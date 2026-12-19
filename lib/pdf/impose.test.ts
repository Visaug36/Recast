import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { loadPdfjs } from '@/lib/registry/converters/_pdfread';
import { runPdfTool } from './engine';
import { bestGrid, bookletOrder, fit, grid, handoutGrid } from './impose';
import { asFile, makePdf, NO_PIXELS } from './testing';
import type { PrintLayout } from './types';

/** Every word on each page with where it sits as shown, from the top left. */
async function placed(bytes: Uint8Array) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out: {
    size: [number, number];
    words: { text: string; x: number; y: number; angle: number }[];
  }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const words = content.items
      .filter((item) => 'str' in item && item.str.trim())
      .map((item) => {
        const it = item as { str: string; transform: number[] };
        const m = pdfjs.Util.transform(viewport.transform, it.transform);
        return {
          text: it.str,
          x: m[4],
          y: m[5],
          angle: Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI),
        };
      });
    out.push({ size: [viewport.width, viewport.height], words });
  }
  await task.destroy();
  return out;
}

const labels = (n: number) => Array.from({ length: n }, (_, i) => `P${i + 1}`);

async function layout(pages: number, layout: PrintLayout, rotate?: number[]) {
  const file = asFile(await makePdf(labels(pages), { rotate }), 'deck.pdf');
  const result = await runPdfTool({ tool: 'print', file, layout }, NO_PIXELS);
  const bytes = new Uint8Array(await result.files[0]!.blob.arrayBuffer());
  return { result, bytes, sheets: await placed(bytes) };
}

/** Labels on a sheet, left to right then top to bottom, by halves when asked. */
const order = (sheet: { words: { text: string; x: number; y: number }[] }) =>
  [...sheet.words]
    .filter((w) => /^P\d+$/.test(w.text))
    .sort((a, b) => (Math.abs(a.y - b.y) > 20 ? a.y - b.y : a.x - b.x))
    .map((w) => w.text);

describe('the arithmetic', () => {
  it('orders a saddle-stitched booklet', () => {
    expect(bookletOrder(8)).toEqual([
      [7, 0],
      [1, 6],
      [5, 2],
      [3, 4],
    ]);
    // Five pages are padded to eight, with the blanks at the end.
    expect(bookletOrder(5)).toEqual([
      [null, 0],
      [1, null],
      [null, 2],
      [3, 4],
    ]);
    // The folded sheet is a booklet of four: back and front outside, inside left and right.
    expect(bookletOrder(4)).toEqual([
      [3, 0],
      [1, 2],
    ]);
  });

  it('fills a grid by rows or columns, top first', () => {
    const area = { x: 0, y: 0, w: 210, h: 210 };
    const rows = grid(area, 2, 2, 'rows', 10);
    expect(rows.map((c) => [c.x, c.y])).toEqual([
      [0, 110],
      [110, 110],
      [0, 0],
      [110, 0],
    ]);
    const cols = grid(area, 2, 2, 'columns', 10);
    expect(cols.map((c) => [c.x, c.y])).toEqual([
      [0, 110],
      [0, 0],
      [110, 110],
      [110, 0],
    ]);
  });

  it('fits without stretching, centred', () => {
    expect(fit({ x: 0, y: 0, w: 100, h: 100 }, 200, 100)).toEqual({
      scale: 0.5,
      x: 0,
      y: 25,
      w: 100,
      h: 50,
    });
  });

  it('picks grids', () => {
    expect(handoutGrid(4, true)).toEqual({ cols: 1, rows: 4 });
    expect(handoutGrid(4, false)).toEqual({ cols: 2, rows: 2 });
    expect(() => handoutGrid(5, false)).toThrow('2, 3, 4, 6 or 9');
    // Two tall pages on a tall side sit one above the other at most; side by side is bigger.
    expect(bestGrid(2, 400, 560, 400, 600)).toMatchObject({ cols: 2, rows: 1 });
    expect(bestGrid(3, 400, 560, 600, 400)).toMatchObject({ cols: 1, rows: 3 });
  });
});

describe('print layouts, read back', () => {
  it('makes a booklet whose sheets fold into the right order', async () => {
    const { sheets, result } = await layout(8, {
      kind: 'booklet',
      paper: 'a4',
      flip: 'short',
    });
    expect(result.files[0]!.filename).toBe('deck-booklet.pdf');
    expect(sheets).toHaveLength(4);
    expect(sheets[0]!.size[0]).toBeGreaterThan(sheets[0]!.size[1]);
    expect(sheets.map(order)).toEqual([
      ['P8', 'P1'],
      ['P2', 'P7'],
      ['P6', 'P3'],
      ['P4', 'P5'],
    ]);
  });

  it('turns the backs over for a printer that flips on the long edge', async () => {
    const { bytes } = await layout(4, { kind: 'booklet', paper: 'a4', flip: 'long' });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([0, 180]);
  });

  it('makes the folded sheet: back and front outside, the two inside pages inside', async () => {
    const { sheets, result } = await layout(4, {
      kind: 'folded',
      paper: 'a3',
      flip: 'short',
    });
    expect(result.files[0]!.filename).toBe('deck-folded-sheet.pdf');
    expect(sheets.map(order)).toEqual([
      ['P4', 'P1'],
      ['P2', 'P3'],
    ]);
    // A3 turned on its side: two A4 halves.
    expect(Math.round(sheets[0]!.size[0])).toBe(1191);
  });

  it('shares eight pages over the four sides of a folded sheet, in reading order', async () => {
    const { sheets, result } = await layout(8, {
      kind: 'folded',
      paper: 'a3',
      flip: 'short',
    });
    // The outside: P7 and P8 on the back (left), P1 and P2 on the front (right).
    const outside = sheets[0]!.words.filter((w) => /^P\d+$/.test(w.text));
    const left = outside.filter((w) => w.x < sheets[0]!.size[0] / 2).map((w) => w.text);
    const right = outside.filter((w) => w.x > sheets[0]!.size[0] / 2).map((w) => w.text);
    expect(left.sort()).toEqual(['P7', 'P8']);
    expect(right.sort()).toEqual(['P1', 'P2']);
    expect(result.warnings[0]!.message).toMatch('2 pages to a side');
  });

  it('puts handouts three to a page with lines beside each', async () => {
    const { sheets, bytes } = await layout(5, {
      kind: 'handouts',
      perPage: 3,
      lines: true,
      paper: 'a4',
    });
    expect(sheets).toHaveLength(2);
    expect(order(sheets[0]!)).toEqual(['P1', 'P2', 'P3', '1 of 2'].slice(0, 3));
    expect(order(sheets[1]!)).toEqual(['P4', 'P5']);
    // Each page is on the left half; the lines are drawn to the right of it.
    expect(
      sheets[0]!.words.filter((w) => /^P/.test(w.text)).every((w) => w.x < 300),
    ).toBe(true);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it('puts four pages to a sheet, by rows or by columns', async () => {
    const rows = await layout(4, {
      kind: 'n-up',
      perSheet: 4,
      paper: 'a4',
      orientation: 'auto',
      order: 'rows',
      borders: true,
    });
    expect(rows.sheets.map(order)).toEqual([['P1', 'P2', 'P3', 'P4']]);
    const cols = await layout(4, {
      kind: 'n-up',
      perSheet: 4,
      paper: 'a4',
      orientation: 'auto',
      order: 'columns',
      borders: false,
    });
    expect(cols.sheets.map(order)).toEqual([['P1', 'P3', 'P2', 'P4']]);
  });

  it('draws a page stored sideways the way it was shown', async () => {
    const source = await placed(await makePdf(labels(2), { rotate: [90, 0] }));
    const { sheets } = await layout(
      2,
      {
        kind: 'n-up',
        perSheet: 2,
        paper: 'a4',
        orientation: 'auto',
        order: 'rows',
        borders: false,
      },
      [90, 0],
    );
    const angle = (list: typeof sheets, text: string) =>
      list.flatMap((s) => s.words).find((w) => w.text === text)!.angle;
    expect(angle(sheets, 'P1')).toBe(angle(source, 'P1'));
    expect(angle(sheets, 'P2')).toBe(0);
  });
});

describe('print layouts keep annotations (v3 review)', () => {
  it('draws a text box written by Annotate into a handout sheet', async () => {
    const file = asFile(await makePdf(labels(2)), 'deck.pdf');
    const annotated = await runPdfTool(
      {
        tool: 'annotate',
        file,
        flatten: false,
        marks: [
          {
            kind: 'text',
            page: 0,
            color: '#c8332b',
            size: 14,
            box: { x: 0.1, y: 0.1, w: 0.6, h: 0.08 },
            text: 'Inkedword',
          },
        ],
      },
      NO_PIXELS,
    );
    const marked = asFile(
      new Uint8Array(await annotated.files[0]!.blob.arrayBuffer()),
      'marked.pdf',
    );
    // Before: the word is in the annotation only, not the page's own text.
    expect(
      (await placed(new Uint8Array(await marked.arrayBuffer())))[0]!.words.map(
        (w) => w.text,
      ),
    ).not.toContain('Inkedword');
    const result = await runPdfTool(
      {
        tool: 'print',
        file: marked,
        layout: { kind: 'handouts', perPage: 2, lines: false, paper: 'a4' },
      },
      NO_PIXELS,
    );
    const sheets = await placed(
      new Uint8Array(await result.files[0]!.blob.arrayBuffer()),
    );
    expect(sheets[0]!.words.map((w) => w.text).join(' ')).toContain('Inkedword');
  });
});
