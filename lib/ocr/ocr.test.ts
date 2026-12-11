// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pageTexts } from '@/lib/pdf/testing';
import type { ProgressFn } from '@/lib/registry/types';
import { RecastError } from '@/lib/registry/shared';
import { paragraphsOf } from './reader';
import { runOcr } from './engine';
import { nodeOcrDeps, textPicture } from './testing';
import { LOW_CONFIDENCE, OCR_DOWNLOAD_MB, type OcrOutput } from './types';

/**
 * Real reading, end to end: the same Tesseract build and English model the
 * browser fetches, on pages drawn for the test, and the output read back by
 * the same readers Recast uses for those formats.
 */

const LINES = [
  'The quick brown fox jumps over the lazy dog.',
  'Recast reads this page without sending it anywhere.',
  'Invoice number 4711 is due on Friday, 12 March.',
];

const fixture = (name: string) =>
  readFileSync(join(process.cwd(), 'test', 'fixtures', name));

const png = (bytes: Uint8Array, name = 'page.png') =>
  new File([bytes as BlobPart], name, { type: 'image/png' });

const pdf = (bytes: Uint8Array, name = 'scan.pdf') =>
  new File([bytes as BlobPart], name, { type: 'application/pdf' });

/**
 * A PDF whose pages are pictures of text, with no text of their own. With
 * `turned`, each picture is stored on its side and the page's /Rotate turns it
 * upright, the way many scanners save a page fed in sideways.
 */
async function scannedPdf(pages: readonly (readonly string[])[], turned = false) {
  const doc = await PDFDocument.create();
  for (const lines of pages) {
    const picture = await textPicture(lines, { dpi: 200 });
    const image = await doc.embedPng(picture.bytes);
    const width = 612;
    const height = (612 * picture.height) / picture.width;
    if (turned) {
      // Stored a quarter turn anticlockwise; shown a quarter turn clockwise.
      const page = doc.addPage([height, width]);
      page.drawImage(image, { x: height, y: 0, width, height, rotate: degrees(90) });
      page.setRotation(degrees(90));
    } else {
      const page = doc.addPage([width, height]);
      page.drawImage(image, { x: 0, y: 0, width, height });
    }
  }
  return doc.save();
}

const words = (s: string) => s.replace(/\s+/g, ' ').trim();

async function run(files: File[], output: OcrOutput, onProgress?: ProgressFn) {
  return runOcr({ files, output }, nodeOcrDeps, onProgress);
}

describe('reading text from a picture', () => {
  it('reads a printed page into plain text, word for word', async () => {
    const picture = await textPicture(LINES);
    const result = await run([png(picture.bytes)], 'txt');
    // Lines come out as lines; Tesseract may also see a paragraph break.
    expect(result.text.split('\n').filter(Boolean)).toEqual(LINES);
    expect(result.files[0]!.filename).toBe('page-text.txt');
    expect(await result.files[0]!.blob.text()).toBe(result.text);
    expect(result.confidence).toBeGreaterThan(85);
    expect(result.warnings).toEqual([]);
  }, 60_000);

  it('reports each page as it reads, and how far through it is', async () => {
    const picture = await textPicture(LINES);
    const seen: Parameters<ProgressFn>[0][] = [];
    await run([png(picture.bytes, 'a.png'), png(picture.bytes, 'b.png')], 'txt', (p) =>
      seen.push(p),
    );
    expect(seen[0]!.phase).toBe('preparing');
    const reading = seen.filter((p) => p.phase === 'reading');
    expect(reading.map((p) => p.done)).toContain(2);
    expect(reading.every((p) => p.total === 2 && p.unit === 'page')).toBe(true);
    // Tesseract's own per-page percentage comes through, so a slow page is
    // still visibly moving.
    expect(reading.some((p) => (p.percent ?? 0) > 0)).toBe(true);
    expect(seen.at(-1)!.phase).toBe('writing');
  }, 60_000);

  it('makes a Word file with the text as paragraphs, a page break per picture', async () => {
    const picture = await textPicture(LINES);
    const result = await run(
      [png(picture.bytes, 'one.png'), png(picture.bytes, 'two.png')],
      'docx',
    );
    expect(result.files[0]!.filename).toBe('scans-text.docx');
    const { readDocx } = await import('@/lib/registry/converters/_docx');
    const { html } = await readDocx(
      new File([await result.files[0]!.blob.arrayBuffer()], 'out.docx'),
    );
    for (const line of LINES) expect(html).toContain(line.replace(/'/g, '&#x27;'));
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await result.files[0]!.blob.arrayBuffer());
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
  }, 60_000);

  it('makes a searchable PDF that looks like the photo and finds its words', async () => {
    const picture = await textPicture(LINES);
    const result = await run([png(picture.bytes, 'receipt.png')], 'pdf');
    const blob = result.files[0]!.blob;
    expect(result.files[0]!.filename).toBe('receipt-text.pdf');
    const doc = await PDFDocument.load(await blob.arrayBuffer());
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('receipt-text');
    // The photo is the page, at A4's long side, and keeps its proportions.
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.max(width, height)).toBeCloseTo(842, 0);
    expect(width / height).toBeCloseTo(picture.width / picture.height, 2);
    const [text] = await pageTexts(blob);
    expect(words(text!)).toBe(words(LINES.join(' ')));
  }, 60_000);

  it('reads a real photo fixture without failing, and says when it finds nothing', async () => {
    // A photo of a scene with no text: Recast must say so, not invent words.
    const result = await run(
      [new File([fixture('photo.jpg')], 'photo.jpg', { type: 'image/jpeg' })],
      'txt',
    );
    const trouble = result.warnings.map((w) => w.message).join(' ');
    if (result.text === '') {
      expect(result.confidence).toBeUndefined();
      expect(trouble).toContain('No text was found on the picture');
    } else {
      // A few stray marks may be read as letters; they must come flagged.
      expect(trouble).toMatch(/unsure|No text/);
    }
  }, 60_000);
});

describe('reading text from a scanned PDF', () => {
  it('reads every page, in order', async () => {
    const bytes = await scannedPdf([[LINES[0]!], [LINES[1]!], [LINES[2]!]]);
    const result = await run([pdf(bytes)], 'txt');
    expect(result.pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(result.text.split('\n\n')).toEqual(LINES);
  }, 60_000);

  it('adds an invisible text layer to the same pages, nothing redrawn', async () => {
    const bytes = await scannedPdf([[LINES[0]!, LINES[1]!], [LINES[2]!]]);
    const result = await run([pdf(bytes, 'contract.pdf')], 'pdf');
    const out = await PDFDocument.load(await result.files[0]!.blob.arrayBuffer());
    const source = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(2);
    expect(out.getPage(0).getSize()).toEqual(source.getPage(0).getSize());
    const texts = await pageTexts(result.files[0]!.blob);
    expect(words(texts[0]!)).toBe(words(`${LINES[0]} ${LINES[1]}`));
    expect(words(texts[1]!)).toBe(words(LINES[2]!));
  }, 60_000);

  it('lines the text layer up with the words on a turned page', async () => {
    const bytes = await scannedPdf([LINES], true);
    const result = await run([pdf(bytes)], 'pdf');
    expect(words(result.text)).toBe(words(LINES.join(' ')));

    // Read the layer as a viewer shows the page: every piece of text placed
    // in the turned page's upright view, then sorted top to bottom, left to
    // right. Laid down unturned, the words would sit across their lines and
    // come back out of order.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({
      data: new Uint8Array(await result.files[0]!.blob.arrayBuffer()),
      verbosity: 0,
    });
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const placed = content.items
      .filter((i): i is typeof i & { str: string; transform: number[] } => 'str' in i)
      .filter((i) => i.str.trim() !== '')
      .map((i) => {
        const [x, y] = viewport.convertToViewportPoint(i.transform[4]!, i.transform[5]!);
        return { str: i.str, x: x!, y: Math.round(y! / 5) };
      })
      .sort((a, b) => a.y - b.y || a.x - b.x);
    expect(words(placed.map((p) => p.str).join(' '))).toBe(words(LINES.join(' ')));
    // And the first word sits where the picture has it: the test page set its
    // first line at 54 pt from the left, on a baseline 72 pt from the top.
    const first = content.items.find((i) => 'str' in i && i.str.startsWith('The')) as {
      transform: number[];
    };
    const [x, y] = viewport.convertToViewportPoint(
      first.transform[4]!,
      first.transform[5]!,
    );
    expect(x).toBeGreaterThan(50);
    expect(x).toBeLessThan(58);
    expect(y).toBeGreaterThan(68);
    expect(y).toBeLessThan(76);
    await task.destroy();
  }, 60_000);

  it('leaves a page that already has text as it was in a searchable PDF', async () => {
    const doc = await PDFDocument.load(await scannedPdf([[LINES[0]!]]));
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const typed = doc.addPage([612, 792]);
    typed.drawText('This page was typed and already has its own text.', {
      x: 54,
      y: 700,
      size: 14,
      font,
    });
    const result = await run([pdf(await doc.save(), 'mixed.pdf')], 'pdf');
    expect(result.pages.map((p) => p.kept)).toEqual([undefined, true]);
    expect(result.warnings.map((w) => w.message)).toContain(
      'Page 2 already had text you can select, so it was left as it was.',
    );
    const texts = await pageTexts(result.files[0]!.blob);
    expect(words(texts[0]!)).toBe(words(LINES[0]!));
    // Exactly the typed text: no guessed second layer on top of it.
    expect(texts[1]).toBe('This page was typed and already has its own text.');
  }, 60_000);

  it('reads a typed page too when the output is text, so nothing is skipped', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc
      .addPage([612, 300])
      .drawText('Typed text reads as text.', { x: 54, y: 200, size: 18, font });
    const result = await run([pdf(await doc.save())], 'txt');
    expect(result.text).toBe('Typed text reads as text.');
    expect(result.pages[0]!.kept).toBeUndefined();
  }, 60_000);

  it('mixes photos and PDFs, keeping their order', async () => {
    const photo = await textPicture([LINES[0]!]);
    const bytes = await scannedPdf([[LINES[1]!], [LINES[2]!]]);
    const result = await run(
      [png(photo.bytes, 'first.png'), pdf(bytes, 'rest.pdf')],
      'pdf',
    );
    expect(result.files[0]!.filename).toBe('scans-text.pdf');
    const texts = await pageTexts(result.files[0]!.blob);
    expect(texts.map(words)).toEqual(LINES);
    expect(result.pages.map((p) => [p.file, p.page])).toEqual([
      [0, 1],
      [1, 1],
      [1, 2],
    ]);
  }, 60_000);
});

describe('confidence', () => {
  it('warns about a page that is hard to read, naming it', async () => {
    // Faint grey type at a low resolution: legible to a person, hard for OCR.
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    const clear = doc.addPage([612, 200]);
    clear.drawText(LINES[0]!, { x: 54, y: 120, size: 16, font });
    const faint = doc.addPage([612, 200]);
    faint.drawText('Smudged faint words barely seen', { x: 54, y: 120, size: 5, font });
    // Rasterised at 40 DPI so the second page is truly blurred.
    const scanned = await PDFDocument.create();
    const { nodePages } = await import('./testing');
    const pages = await nodePages(await doc.save());
    for (let i = 0; i < 2; i += 1) {
      const pic = await pages.draw(i, i === 0 ? 300 : 40);
      const image = await scanned.embedPng(pic.bytes);
      scanned
        .addPage([612, 200])
        .drawImage(image, { x: 0, y: 0, width: 612, height: 200 });
    }
    await pages.close();
    const result = await run([pdf(await scanned.save())], 'txt');
    const [first, second] = result.pages;
    expect(first!.confidence).toBeGreaterThan(LOW_CONFIDENCE);
    const messages = result.warnings.map((w) => w.message);
    if (second!.words === 0) {
      expect(messages).toContain(
        'No text was found on page 2. A sharper, brighter photo usually helps.',
      );
    } else {
      expect(second!.confidence).toBeLessThan(LOW_CONFIDENCE);
      expect(messages).toContain(
        'The reader was unsure of the text on page 2, so some words may be wrong. Check them against the original.',
      );
    }
    expect(messages.join(' ')).not.toContain('page 1');
  }, 60_000);

  it('weights the overall figure by how many words each page has', async () => {
    const picture = await textPicture(LINES);
    const result = await run(
      [png(picture.bytes, 'a.png'), png(picture.bytes, 'b.png')],
      'txt',
    );
    const [a, b] = result.pages;
    expect(result.confidence).toBe(
      Math.round(
        (a!.confidence * a!.words + b!.confidence * b!.words) / (a!.words + b!.words),
      ),
    );
  }, 60_000);
});

describe('what it refuses', () => {
  it('turns down a file that is neither a picture nor a PDF, in a sentence', async () => {
    const promise = run(
      [new File(['hello'], 'notes.txt', { type: 'text/plain' })],
      'txt',
    );
    await expect(promise).rejects.toBeInstanceOf(RecastError);
    await expect(promise).rejects.toThrow(
      'notes.txt is not a picture or a PDF that Recast can read text from.',
    );
  });

  it('asks for a file when there is none', async () => {
    await expect(run([], 'txt')).rejects.toThrow('Add a photo, a scan or a PDF first.');
  });
});

describe('Tesseract output', () => {
  it('keeps words with boxes and drops empty ones', () => {
    const json = JSON.stringify({
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    {
                      text: 'Hello',
                      confidence: 96,
                      bbox: { x0: 1, y0: 2, x1: 3, y1: 4 },
                    },
                    { text: '  ', confidence: 10, bbox: { x0: 1, y0: 2, x1: 3, y1: 4 } },
                    { text: 'world', confidence: 140 },
                  ],
                },
                { words: [] },
              ],
            },
          ],
        },
      ],
    });
    expect(paragraphsOf(json)).toEqual([
      {
        lines: [
          {
            words: [
              { text: 'Hello', box: { x0: 1, y0: 2, x1: 3, y1: 4 }, confidence: 96 },
            ],
          },
        ],
      },
    ]);
    expect(paragraphsOf('not json')).toEqual([]);
  });
});

describe('what the first reading fetches', () => {
  it('is the size the page says it is', async () => {
    const { statSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    const core = dirname(require.resolve('tesseract.js-core/package.json'));
    const eng = dirname(require.resolve('@tesseract.js-data/eng/package.json'));
    const bytes = [
      join(core, 'tesseract-core-simd-lstm.wasm'),
      join(core, 'tesseract-core-simd-lstm.js'),
      join(eng, '4.0.0_best_int/eng.traineddata.gz'),
    ].reduce((sum, file) => sum + statSync(file).size, 0);
    expect(Math.round(bytes / (1024 * 1024))).toBe(OCR_DOWNLOAD_MB);
  });
});
