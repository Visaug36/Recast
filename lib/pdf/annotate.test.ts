import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream } from 'pdf-lib';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { loadPdfjs } from '@/lib/registry/converters/_pdfread';
import { annotate, rgbOf, wrapText } from './annotate';
import { runPdfTool } from './engine';
import { asFile, makePdf, NO_PIXELS, pageTexts } from './testing';
import type { Mark } from './types';
import { readingOrder, selectWords, splitWords } from './words';

const PNG = new Uint8Array(readFileSync(join(process.cwd(), 'public', 'icon-192.png')));

const MARKS: Mark[] = [
  {
    kind: 'highlight',
    page: 0,
    color: '#ffd400',
    quads: [{ x: 0.1, y: 0.15, w: 0.5, h: 0.04 }],
    text: 'Page one',
  },
  {
    kind: 'underline',
    page: 0,
    color: '#2b6cb0',
    quads: [{ x: 0.1, y: 0.3, w: 0.4, h: 0.03 }],
  },
  {
    kind: 'strike',
    page: 0,
    color: '#c8332b',
    quads: [{ x: 0.1, y: 0.4, w: 0.4, h: 0.03 }],
  },
  {
    kind: 'ink',
    page: 0,
    color: '#000000',
    width: 3,
    paths: [
      [
        { x: 0.2, y: 0.6 },
        { x: 0.3, y: 0.65 },
        { x: 0.4, y: 0.6 },
      ],
      [{ x: 0.5, y: 0.5 }],
    ],
  },
  {
    kind: 'text',
    page: 0,
    color: '#1a6f41',
    size: 14,
    box: { x: 0.5, y: 0.7, w: 0.4, h: 0.1 },
    text: 'Revise this for Thursday',
  },
  {
    kind: 'note',
    page: 0,
    color: '#ffd400',
    at: { x: 0.8, y: 0.1 },
    text: 'سؤال للامتحان',
  },
  {
    kind: 'image',
    page: 0,
    box: { x: 0.1, y: 0.8, w: 0.2, h: 0.1 },
    image: new Blob([PNG], { type: 'image/png' }),
  },
];

async function annotsOf(bytes: Uint8Array) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    out.push(await page.getAnnotations());
  }
  await task.destroy();
  return out;
}

describe('the annotator writes real annotations', () => {
  it('writes every kind, each with an appearance, read back by pdf.js', async () => {
    const file = asFile(await makePdf(['Page one', 'Page two']), 'notes.pdf');
    const result = await runPdfTool(
      { tool: 'annotate', file, marks: MARKS, flatten: false },
      NO_PIXELS,
    );
    expect(result.files[0]!.filename).toBe('notes-annotated.pdf');
    const bytes = new Uint8Array(await result.files[0]!.blob.arrayBuffer());
    const [first, second] = await annotsOf(bytes);
    expect(second).toEqual([]);
    const types = first!.map((a: { subtype: string }) => a.subtype);
    expect(types).toEqual([
      'Highlight',
      'Underline',
      'StrikeOut',
      'Ink',
      'FreeText',
      'Text',
      'Stamp',
    ]);
    const byType = Object.fromEntries(
      first!.map((a: { subtype: string }) => [a.subtype, a]),
    ) as Record<string, Record<string, unknown>>;
    // The note keeps any language: it is a string, not drawn text.
    expect(byType.Text!.contentsObj).toMatchObject({ str: 'سؤال للامتحان' });
    expect(byType.FreeText!.contentsObj).toMatchObject({
      str: 'Revise this for Thursday',
    });
    // 400 × 600 points: the highlight's top left is at (40, 510).
    const quad = byType.Highlight!.quadPoints as Float32Array;
    expect(Math.round(quad[0]!)).toBe(40);
    expect(Math.round(quad[1]!)).toBe(510);
    expect(Math.round(quad[2]!)).toBe(240);
    expect(Array.from(byType.Highlight!.color as Uint8ClampedArray)).toEqual([
      255, 212, 0,
    ]);
    expect((byType.Ink!.inkLists as unknown[]).length).toBe(2);
    expect(byType.Stamp!.hasAppearance).toBe(true);
    for (const a of first!)
      expect((a as { hasAppearance: boolean }).hasAppearance).toBe(true);

    // The page's own text is untouched.
    expect(await pageTexts(result.files[0]!.blob)).toEqual(['Page one', 'Page two']);
  });

  it('puts marks where the reader saw them on a turned page', async () => {
    const doc = await PDFDocument.load(await makePdf(['Sideways'], { rotate: [90] }));
    await annotate(doc, [
      {
        kind: 'highlight',
        page: 0,
        color: '#ffff00',
        quads: [{ x: 0, y: 0, w: 0.5, h: 0.1 }],
      },
    ]);
    const page = doc.getPage(0);
    const annots = page.node.lookup(PDFName.of('Annots'), PDFArray);
    const annot = annots.lookup(0, PDFDict);
    const quad = annot.lookup(PDFName.of('QuadPoints'), PDFArray).asArray().map(Number);
    // Shown 600 wide and 400 tall. Its top left is the page's (0, 0), and its
    // top right, 300 points along, is 300 points up the stored page.
    expect(quad.slice(0, 4).map((v) => Math.round(Number(v.toString())))).toEqual([
      0, 0, 0, 300,
    ]);
  });

  it('paints the marks into the pages when asked, and keeps notes as notes', async () => {
    const file = asFile(await makePdf(['Page one']), 'flat.pdf');
    const result = await runPdfTool(
      { tool: 'annotate', file, marks: MARKS, flatten: true },
      NO_PIXELS,
    );
    const bytes = new Uint8Array(await result.files[0]!.blob.arrayBuffer());
    const [first] = await annotsOf(bytes);
    expect(first!.map((a: { subtype: string }) => a.subtype)).toEqual(['Text']);
    expect(result.warnings.map((w) => w.message).join(' ')).toMatch(/part of the pages/);
    const doc = await PDFDocument.load(bytes);
    const xobjects = doc
      .getPage(0)
      .node.Resources()!
      .lookup(PDFName.of('XObject'), PDFDict);
    expect(xobjects.keys().filter((k) => /RecastMark/.test(k.toString()))).toHaveLength(
      6,
    );
  });

  it('refuses what it cannot draw, in a sentence', async () => {
    const file = asFile(await makePdf(['x']));
    await expect(
      runPdfTool({ tool: 'annotate', file, marks: [], flatten: false }, NO_PIXELS),
    ).rejects.toThrow('Add a mark');
    await expect(
      runPdfTool(
        {
          tool: 'annotate',
          file,
          marks: [
            {
              kind: 'text',
              page: 0,
              color: '#000000',
              size: 12,
              box: { x: 0, y: 0, w: 0.5, h: 0.1 },
              text: 'مرحبا',
            },
          ],
          flatten: false,
        },
        NO_PIXELS,
      ),
    ).rejects.toThrow('sticky note takes any language');
    await expect(
      runPdfTool(
        {
          tool: 'annotate',
          file,
          marks: [
            { kind: 'note', page: 3, color: '#000000', at: { x: 0, y: 0 }, text: 'a' },
          ],
          flatten: false,
        },
        NO_PIXELS,
      ),
    ).rejects.toThrow('There is no page 4');
  });

  it('draws the highlight with multiply, so the text shows through', async () => {
    const doc = await PDFDocument.load(await makePdf(['x']));
    await annotate(doc, [MARKS[0]!]);
    const annot = doc
      .getPage(0)
      .node.lookup(PDFName.of('Annots'), PDFArray)
      .lookup(0, PDFDict);
    const ap = annot.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'));
    const raw = ap as PDFRawStream;
    const content = inflateSync(raw.getContents()).toString('latin1');
    expect(content).toMatch(/\/GS0 gs 1 0\.831 0 rg/);
    const gs = raw.dict
      .lookup(PDFName.of('Resources'), PDFDict)
      .lookup(PDFName.of('ExtGState'), PDFDict)
      .lookup(PDFName.of('GS0'), PDFDict);
    expect(gs.get(PDFName.of('BM'))?.toString()).toBe('/Multiply');
  });
});

describe('helpers', () => {
  it('reads colours and wraps lines', () => {
    expect(rgbOf('#ff8000')).toEqual([1, 0.502, 0]);
    expect(rgbOf('nonsense')).toEqual([0, 0, 0]);
    expect(wrapText('one two three four', 9, (s) => s.length)).toEqual([
      'one two',
      'three',
      'four',
    ]);
    expect(wrapText('a\n\nb', 10, (s) => s.length)).toEqual(['a', '', 'b']);
  });
});

describe('words on a page', () => {
  const runs = [
    { text: 'The quick brown', x: 100, y: 120, size: 10, angle: 0, width: 150 },
    { text: 'fox jumps', x: 100, y: 140, size: 10, angle: 0, width: 90 },
    { text: 'sideways', x: 50, y: 300, size: 10, angle: Math.PI / 2, width: 80 },
  ];
  const words = splitWords(runs, 500, 1000);

  it('cuts runs into words and leaves out text that is not left to right', () => {
    expect(words.map((w) => w.text)).toEqual(['The', 'quick', 'brown', 'fox', 'jumps']);
    expect(words[1]!.x).toBeCloseTo(0.28, 2);
    expect(words[1]!.w).toBeCloseTo(0.1, 2);
  });

  it('selects from one word to another like a reader does, one box per line', () => {
    const ordered = readingOrder(words);
    const picked = selectWords(ordered, { x: 0.3, y: 0.115 }, { x: 0.22, y: 0.135 });
    expect(picked.text).toBe('quick brown fox');
    expect(picked.boxes).toHaveLength(2);
    // Dragged backwards, the same words.
    expect(selectWords(ordered, { x: 0.22, y: 0.135 }, { x: 0.3, y: 0.115 }).text).toBe(
      'quick brown fox',
    );
  });
});
