import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { said } from '@/test/fixtures';
import { diffLines } from './compare';
import { inspect, runPdfTool } from './engine';
import { rotationOf } from './frame';
import { parseRanges, pageSet, rangeLabel } from './ranges';
import { numberLabel, fillTokens } from './stamp';
import { asFile, makePdf, NO_PIXELS, pageTexts } from './testing';

const PHOTO = new Uint8Array(
  readFileSync(join(process.cwd(), 'test', 'fixtures', 'photo.jpg')),
);

async function load(blob: Blob) {
  return PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), {
    updateMetadata: false,
  });
}

describe('page ranges', () => {
  it('reads ranges as people type them', () => {
    expect(parseRanges('1-3, 5', 6)).toEqual([[0, 1, 2], [4]]);
    expect(parseRanges('4-', 6)).toEqual([[3, 4, 5]]);
    expect(parseRanges('-2; 6', 6)).toEqual([[0, 1], [5]]);
    expect(parseRanges('2–3', 6)).toEqual([[1, 2]]);
    expect([...pageSet('', 3)]).toEqual([0, 1, 2]);
  });

  it('says what is wrong with a range in a sentence', () => {
    expect(() => parseRanges('', 3)).toThrow('Type the pages to use');
    expect(() => parseRanges('7', 3)).toThrow(
      'There is no page 7: this PDF has 3 pages.',
    );
    expect(() => parseRanges('3-1', 3)).toThrow('runs backwards');
    expect(() => parseRanges('a', 3)).toThrow('is not a page');
  });

  it('labels a file by its pages', () => {
    expect(rangeLabel([2])).toBe('3');
    expect(rangeLabel([0, 1, 2, 3])).toBe('1-4');
    expect(rangeLabel([0, 1, 6])).toBe('1-2-7');
  });
});

describe('organize', () => {
  it('reorders, rotates, duplicates and inserts blank pages', async () => {
    const file = asFile(await makePdf(['Alpha page', 'Beta page', 'Gamma page']));
    const result = await runPdfTool(
      {
        tool: 'organize',
        files: [file],
        plan: [
          { kind: 'page', file: 0, page: 2, rotate: 90 },
          { kind: 'blank', width: 400, height: 600 },
          { kind: 'page', file: 0, page: 0, rotate: 0 },
          { kind: 'page', file: 0, page: 0, rotate: 180 },
        ],
      },
      NO_PIXELS,
    );
    const out = await load(result.files[0]!.blob);
    expect(out.getPageCount()).toBe(4);
    expect(out.getPages().map(rotationOf)).toEqual([90, 0, 0, 180]);
    const texts = await pageTexts(result.files[0]!.blob);
    expect(texts[0]).toBe('Gamma page');
    expect(texts[1]).toBeUndefined();
    expect(texts[2]).toBe('Alpha page');
    expect(texts[3]).toBe('Alpha page');
    expect(result.files[0]!.filename).toBe('test-organized.pdf');
  });

  it('shares one copy of a font between the pages that use it', async () => {
    const pages = Array.from({ length: 30 }, (_, i) => `Page ${i + 1}`);
    const file = asFile(await makePdf(pages));
    const plan = pages.map((_, page) => ({
      kind: 'page' as const,
      file: 0,
      page,
      rotate: 0 as const,
    }));
    const result = await runPdfTool({ tool: 'organize', files: [file], plan }, NO_PIXELS);
    const out = await load(result.files[0]!.blob);
    const fonts = out.context
      .enumerateIndirectObjects()
      .filter(([, o]) => o.toString().includes('/Type /Font'));
    expect(fonts.length).toBe(1);
  });

  it('refuses to save a file with no pages', async () => {
    const file = asFile(await makePdf(['Only']));
    await expect(
      runPdfTool({ tool: 'organize', files: [file], plan: [] }, NO_PIXELS),
    ).rejects.toThrow('There are no pages left to save.');
  });
});

describe('merge and split', () => {
  it('merges files in order', async () => {
    const a = asFile(await makePdf(['First A', 'Second A']), 'a.pdf');
    const b = asFile(await makePdf(['Only B']), 'b.pdf');
    const result = await runPdfTool({ tool: 'merge', files: [a, b] }, NO_PIXELS);
    expect(await pageTexts(result.files[0]!.blob)).toEqual([
      'First A',
      'Second A',
      'Only B',
    ]);
    expect(result.files[0]!.filename).toBe('a-merged.pdf');
  });

  it('asks for a second file before merging', async () => {
    const a = asFile(await makePdf(['First A']));
    await expect(runPdfTool({ tool: 'merge', files: [a] }, NO_PIXELS)).rejects.toThrow(
      'at least two',
    );
  });

  it('splits by range, every N pages and page by page', async () => {
    const file = asFile(await makePdf(['P1', 'P2', 'P3', 'P4', 'P5']), 'book.pdf');
    const ranges = await runPdfTool(
      { tool: 'split', file, mode: { kind: 'ranges', ranges: '1-2, 5' } },
      NO_PIXELS,
    );
    expect(ranges.files.map((f) => f.filename)).toEqual([
      'book-pages-1-2.pdf',
      'book-page-5.pdf',
    ]);
    expect(await pageTexts(ranges.files[0]!.blob)).toEqual(['P1', 'P2']);
    expect(await pageTexts(ranges.files[1]!.blob)).toEqual(['P5']);

    const every = await runPdfTool(
      { tool: 'split', file, mode: { kind: 'every', n: 2 } },
      NO_PIXELS,
    );
    expect(every.files).toHaveLength(3);
    expect(await pageTexts(every.files[2]!.blob)).toEqual(['P5']);

    const each = await runPdfTool(
      { tool: 'split', file, mode: { kind: 'each' } },
      NO_PIXELS,
    );
    expect(each.files).toHaveLength(5);
  });

  it('warns when bookmarks cannot come along', async () => {
    const doc = await PDFDocument.load(await makePdf(['One']));
    doc.catalog.set(PDFName.of('Outlines'), doc.context.obj({ Type: 'Outlines' }));
    const file = asFile(await doc.save());
    const result = await runPdfTool(
      { tool: 'split', file, mode: { kind: 'each' } },
      NO_PIXELS,
    );
    expect(result.warnings.map((w) => w.severity)).toContain('lost');
    expect(said(result.warnings)).toContain('bookmarks');
  });
});

describe('stamp', () => {
  it('writes page numbers, a header and a footer on the chosen pages', async () => {
    const file = asFile(await makePdf(['One', 'Two', 'Three']));
    const result = await runPdfTool(
      {
        tool: 'stamp',
        file,
        settings: {
          pages: '2-3',
          numbers: { position: 'bottom-center', style: 'n-of-total', start: 1 },
          header: { text: 'Quarterly report', align: 'left' },
          footer: { text: 'Page {page} of {total}', align: 'right' },
        },
      },
      NO_PIXELS,
    );
    const texts = await pageTexts(result.files[0]!.blob);
    expect(texts[0]).toBe('One');
    expect(texts[1]).toContain('Quarterly report');
    expect(texts[1]).toContain('1 of 2');
    expect(texts[2]).toContain('Page 2 of 2');
  });

  it('draws a text watermark on a page stored sideways', async () => {
    const file = asFile(await makePdf(['Sideways'], { rotate: [90] }));
    const result = await runPdfTool(
      {
        tool: 'stamp',
        file,
        settings: {
          pages: '',
          watermark: {
            kind: 'text',
            text: 'DRAFT',
            opacity: 0.2,
            size: 60,
            diagonal: true,
          },
        },
      },
      NO_PIXELS,
    );
    expect((await pageTexts(result.files[0]!.blob))[0]).toContain('DRAFT');
  });

  it('places an image watermark', async () => {
    const file = asFile(await makePdf(['Page']));
    const result = await runPdfTool(
      {
        tool: 'stamp',
        file,
        settings: {
          pages: '',
          watermark: {
            kind: 'image',
            image: new Blob([PHOTO]),
            opacity: 0.3,
            scale: 0.5,
          },
        },
      },
      NO_PIXELS,
    );
    const out = await load(result.files[0]!.blob);
    const images = out.context
      .enumerateIndirectObjects()
      .filter(
        ([, o]) =>
          o instanceof PDFRawStream &&
          o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'),
      );
    expect(images).toHaveLength(1);
  });

  it('says so when text needs letters the built-in font lacks', async () => {
    const file = asFile(await makePdf(['Page']));
    await expect(
      runPdfTool(
        {
          tool: 'stamp',
          file,
          settings: { pages: '', header: { text: 'تقرير', align: 'center' } },
        },
        NO_PIXELS,
      ),
    ).rejects.toThrow('Western European letters');
  });

  it('labels numbers in each style', () => {
    expect(numberLabel('n', 3, 9)).toBe('3');
    expect(numberLabel('n-of-total', 3, 9)).toBe('3 of 9');
    expect(numberLabel('page-n', 3, 9)).toBe('Page 3');
    expect(fillTokens('{page}/{total}', 2, 5)).toBe('2/5');
  });
});

describe('crop and sign', () => {
  it('crops to the box the reader drew, on a page stored sideways too', async () => {
    const file = asFile(await makePdf(['Upright', 'Turned'], { rotate: [0, 90] }));
    const result = await runPdfTool(
      { tool: 'crop', file, box: { x: 0.1, y: 0.2, w: 0.5, h: 0.25 }, pages: '' },
      NO_PIXELS,
    );
    const out = await load(result.files[0]!.blob);
    const upright = out.getPage(0).getCropBox();
    // 400 × 600 page: left 10%, top 20% down, half wide, a quarter high.
    expect(upright.x).toBeCloseTo(40);
    expect(upright.width).toBeCloseTo(200);
    expect(upright.y).toBeCloseTo(600 * (1 - 0.45));
    expect(upright.height).toBeCloseTo(150);
    // Turned a quarter: the reader sees a 600 × 400 page.
    const turned = out.getPage(1).getCropBox();
    expect(turned.width).toBeCloseTo(0.25 * 400);
    expect(turned.height).toBeCloseTo(0.5 * 600);
    expect(said(result.warnings)).toContain('Redact');
  });

  it('places a signature picture on the chosen page', async () => {
    const file = asFile(await makePdf(['Sign here', 'Second']));
    const result = await runPdfTool(
      {
        tool: 'sign',
        file,
        signature: new Blob([PHOTO]),
        placements: [{ page: 1, x: 0.5, y: 0.8, w: 0.3, h: 0.1 }],
      },
      NO_PIXELS,
    );
    const out = await load(result.files[0]!.blob);
    const xobjects = (page: number) =>
      out.getPage(page).node.Resources()?.lookup(PDFName.of('XObject'))?.toString() ?? '';
    expect(xobjects(0)).not.toContain('Image');
    expect(xobjects(1)).toContain('Image');
    expect(said(result.warnings)).toContain('not a certified digital signature');
  });
});

describe('forms', () => {
  async function formPdf() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 600]);
    const form = doc.getForm();
    const name = form.createTextField('name');
    name.addToPage(page, { x: 40, y: 500, width: 200, height: 24 });
    const agree = form.createCheckBox('agree');
    agree.addToPage(page, { x: 40, y: 450, width: 16, height: 16 });
    const size = form.createDropdown('size');
    size.addOptions(['Small', 'Large']);
    size.addToPage(page, { x: 40, y: 400, width: 120, height: 24 });
    const locked = form.createTextField('id');
    locked.setText('A-17');
    locked.enableReadOnly();
    locked.addToPage(page, { x: 40, y: 350, width: 120, height: 24 });
    return asFile(await doc.save(), 'form.pdf');
  }

  it('lists the fields of a form', async () => {
    const info = await inspect(await formPdf());
    expect(info.fields.map((f) => [f.name, f.kind])).toEqual([
      ['name', 'text'],
      ['agree', 'checkbox'],
      ['size', 'dropdown'],
      ['id', 'text'],
    ]);
    expect(info.fields[2]!.options).toEqual(['Small', 'Large']);
    expect(info.fields[3]!.readOnly).toBe(true);
  });

  it('fills a form and keeps it editable', async () => {
    const result = await runPdfTool(
      {
        tool: 'fill',
        file: await formPdf(),
        values: { name: 'Naram Awar', agree: true, size: 'Large', id: 'B-99' },
        flatten: false,
      },
      NO_PIXELS,
    );
    const info = await inspect(new File([result.files[0]!.blob], 'filled.pdf'));
    const value = (name: string) => info.fields.find((f) => f.name === name)?.value;
    expect(value('name')).toBe('Naram Awar');
    expect(value('agree')).toBe(true);
    expect(value('size')).toBe('Large');
    expect(value('id')).toBe('A-17');
    expect(said(result.warnings)).toContain('locked by the form');
  });

  it('flattens the answers into the page', async () => {
    const result = await runPdfTool(
      {
        tool: 'fill',
        file: await formPdf(),
        values: { name: 'Flat Answer' },
        flatten: true,
      },
      NO_PIXELS,
    );
    const info = await inspect(new File([result.files[0]!.blob], 'flat.pdf'));
    expect(info.fields).toEqual([]);
    expect((await pageTexts(result.files[0]!.blob))[0]).toContain('Flat Answer');
  });
});

describe('metadata', () => {
  async function described() {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.setTitle('Secret plans');
    doc.setAuthor('Someone Private');
    doc.setProducer('Some Editor 9');
    doc.catalog.set(
      PDFName.of('Metadata'),
      doc.context.register(doc.context.flateStream('<x:xmpmeta/>')),
    );
    return asFile(await doc.save());
  }

  it('reads, edits and removes single fields', async () => {
    const file = await described();
    const before = await inspect(file);
    expect(before.metadata.title).toBe('Secret plans');
    const result = await runPdfTool(
      {
        tool: 'metadata',
        file,
        strip: false,
        fields: { ...before.metadata, title: 'Public plans', author: '' },
      },
      NO_PIXELS,
    );
    const after = await inspect(new File([result.files[0]!.blob], 'x.pdf'));
    expect(after.metadata.title).toBe('Public plans');
    expect(after.metadata.author).toBe('');
    expect(after.metadata.producer).toBe('Some Editor 9');
    const out = await load(result.files[0]!.blob);
    expect(out.catalog.has(PDFName.of('Metadata'))).toBe(false);
  });

  it('strips every detail for privacy', async () => {
    const result = await runPdfTool(
      { tool: 'metadata', file: await described(), strip: true, fields: {} as never },
      NO_PIXELS,
    );
    const bytes = new Uint8Array(await result.files[0]!.blob.arrayBuffer());
    const raw = new TextDecoder('latin1').decode(bytes);
    expect(raw).not.toContain('Someone Private');
    expect(raw).not.toContain('Some Editor');
    expect(raw).not.toContain('pdf-lib');
    const after = await inspect(new File([bytes], 'x.pdf'));
    expect(Object.values(after.metadata).every((v) => v === '')).toBe(true);
  });
});

describe('passwords', () => {
  it('protects with a password and unlocks with the same one', async () => {
    const file = asFile(await makePdf(['Private words']), 'bank.pdf');
    const locked = await runPdfTool(
      {
        tool: 'protect',
        file,
        password: 'open sesame',
        allow: { print: true, copy: false, edit: false },
      },
      NO_PIXELS,
    );
    const lockedFile = new File([locked.files[0]!.blob], 'bank-protected.pdf');
    expect((await inspect(lockedFile)).encrypted).toBe(true);
    await expect(
      runPdfTool(
        {
          tool: 'stamp',
          file: lockedFile,
          settings: { pages: '', footer: { text: 'x', align: 'left' } },
        },
        NO_PIXELS,
      ),
    ).rejects.toThrow('has a password');
    // The words are not readable in the bytes.
    const raw = new TextDecoder('latin1').decode(
      new Uint8Array(await lockedFile.arrayBuffer()),
    );
    expect(raw).toContain('/Encrypt');

    await expect(
      runPdfTool({ tool: 'unlock', file: lockedFile, password: 'wrong' }, NO_PIXELS),
    ).rejects.toThrow('That password is not right');
    const open = await runPdfTool(
      { tool: 'unlock', file: lockedFile, password: 'open sesame' },
      NO_PIXELS,
    );
    expect(await pageTexts(open.files[0]!.blob)).toEqual(['Private words']);
    expect((await inspect(new File([open.files[0]!.blob], 'x.pdf'))).encrypted).toBe(
      false,
    );
  }, 30_000);

  it('will not unlock a file that has no password', async () => {
    const file = asFile(await makePdf(['Plain']));
    await expect(
      runPdfTool({ tool: 'unlock', file, password: 'x' }, NO_PIXELS),
    ).rejects.toThrow('no password to remove');
  }, 30_000);
});

describe('redaction', () => {
  it('removes the redacted text from the file, not just from view', async () => {
    const secret = 'Account number 4417 1234 5678';
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const first = doc.addPage([400, 600]);
    first.drawText('Dear customer,', { x: 40, y: 540, size: 14, font });
    first.drawText(secret, { x: 40, y: 500, size: 14, font });
    doc
      .addPage([400, 600])
      .drawText('Nothing private here', { x: 40, y: 500, size: 14, font });
    doc.setSubject(secret);
    const file = asFile(await doc.save(), 'letter.pdf');

    const drawn: number[] = [];
    const result = await runPdfTool(
      {
        tool: 'redact',
        file,
        boxes: [{ page: 0, x: 0.05, y: 0.13, w: 0.9, h: 0.06 }],
      },
      {
        ...NO_PIXELS,
        rasterizer: async () => async (page) => {
          drawn.push(page);
          return PHOTO;
        },
      },
    );
    expect(drawn).toEqual([0]);
    const blob = result.files[0]!.blob;
    const raw = new TextDecoder('latin1').decode(
      new Uint8Array(await blob.arrayBuffer()),
    );
    expect(raw).not.toContain('4417');
    const texts = await pageTexts(blob);
    expect(texts.join(' ')).not.toContain('4417');
    expect(texts.join(' ')).not.toContain('Dear customer');
    expect(texts[1]).toBe('Nothing private here');
    const out = await load(blob);
    expect(out.getPageCount()).toBe(2);
    expect(out.getSubject()).toBeUndefined();
    expect(result.warnings.map((w) => w.severity)).toEqual(['note', 'lost']);
  });

  it('asks for a box first', async () => {
    const file = asFile(await makePdf(['x']));
    await expect(
      runPdfTool({ tool: 'redact', file, boxes: [] }, NO_PIXELS),
    ).rejects.toThrow('Draw a box');
  });
});

describe('compress', () => {
  async function withPhoto() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 600]);
    // A noisy 300 × 300 picture stored as zipped pixels: large, like a scan.
    let seed = 2463534242;
    const pixels = new Uint8Array(300 * 300 * 3).map(() => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed & 0xff;
    });
    const stream = doc.context.flateStream(pixels, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 300,
      Height: 300,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
    });
    const ref = doc.context.register(stream);
    page.node.setXObject(PDFName.of('Im0'), ref);
    page.pushOperators();
    return asFile(await doc.save());
  }

  it('re-encodes pictures that shrink and reports both sizes', async () => {
    const file = await withPhoto();
    const seen: string[] = [];
    const result = await runPdfTool(
      { tool: 'compress', file, level: 'balanced' },
      {
        ...NO_PIXELS,
        codec: async (input, maxSide, quality) => {
          seen.push(`${input.kind} ${input.width}x${input.height} ${maxSide} ${quality}`);
          return { bytes: PHOTO, width: 64, height: 64 };
        },
      },
    );
    expect(seen).toEqual(['raw 300x300 1600 0.72']);
    expect(result.sizes!.after).toBeLessThan(result.sizes!.before);
    const out = await load(result.files[0]!.blob);
    const image = out.context
      .enumerateIndirectObjects()
      .map(([, o]) => o)
      .find(
        (o): o is PDFRawStream =>
          o instanceof PDFRawStream &&
          o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'),
      )!;
    expect(image.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
    expect(image.dict.get(PDFName.of('Width'))!.toString()).toBe('64');
    expect(result.files[0]!.filename).toBe('test-compressed.pdf');
  });

  it('hands back the original when nothing gets smaller', async () => {
    const file = asFile(await makePdf(['Text only']));
    const result = await runPdfTool(
      { tool: 'compress', file, level: 'strong' },
      NO_PIXELS,
    );
    expect(result.files[0]!.filename).toBe('test.pdf');
    expect(result.sizes).toEqual({ before: file.size, after: file.size });
    expect(said(result.warnings)).toContain('already about as small');
  });
});

describe('compare', () => {
  const lines = (...text: string[]) => text.map((t) => ({ text: t, page: 1 }));

  it('finds lines removed and added', () => {
    const result = diffLines(lines('a', 'b', 'c', 'd'), lines('a', 'c', 'd', 'e'));
    expect(
      result.chunks.map((c) => [c.kind, c.lines.map((l) => l.text).join('')]),
    ).toEqual([
      ['same', 'a'],
      ['removed', 'b'],
      ['same', 'cd'],
      ['added', 'e'],
    ]);
    expect([result.removed, result.added]).toEqual([1, 1]);
  });

  it('handles identical, empty and unrelated files', () => {
    expect(diffLines(lines('x', 'y'), lines('x', 'y')).chunks).toHaveLength(1);
    expect(diffLines([], lines('x')).added).toBe(1);
    const changed = diffLines(lines('a', 'b'), lines('c', 'd'));
    expect([changed.removed, changed.added]).toEqual([2, 2]);
  });

  it('compares two real PDFs', async () => {
    const a = asFile(
      await makePdf(['The fee is 40 dollars', 'Signed by both']),
      'v1.pdf',
    );
    const b = asFile(
      await makePdf(['The fee is 45 dollars', 'Signed by both']),
      'v2.pdf',
    );
    const result = await runPdfTool({ tool: 'compare', a, b }, NO_PIXELS);
    expect(result.compare!.removed).toBe(1);
    expect(result.compare!.added).toBe(1);
    const removed = result.compare!.chunks.find((c) => c.kind === 'removed')!;
    expect(removed.lines[0]).toEqual({ text: 'The fee is 40 dollars', page: 1 });
  });
});

describe('inspect', () => {
  it('reports each page as the reader sees it', async () => {
    const info = await inspect(asFile(await makePdf(['a', 'b'], { rotate: [0, 270] })));
    expect(info.pages).toEqual([
      { width: 400, height: 600, rotation: 0 },
      { width: 600, height: 400, rotation: 270 },
    ]);
    expect(info.encrypted).toBe(false);
  });
});
