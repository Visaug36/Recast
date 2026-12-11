import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fixture } from '@/test/fixtures';
import { assemble, combinedFilename, stemOf } from './assemble';
import { sniffImage } from './detect';
import { jpegOrientation } from './exif';
import { layoutPage } from './layout';
import { DEFAULT_SETTINGS } from './types';

async function bytes(name: string) {
  return new Uint8Array(await fixture(name).arrayBuffer());
}

/**
 * Opens a PDF and reports each page's size and how many images it draws.
 *
 * pdf-lib reads it back rather than pdf.js: the point is the page tree and the
 * image objects, which pdf-lib exposes directly, and pdf.js needs browser
 * features that the test runtime lacks.
 */
async function readPdf(blob: Blob) {
  const doc = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), {
    updateMetadata: false,
  });
  const pages = doc.getPages().map((page) => {
    const { width, height } = page.getSize();
    const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    return { width, height, images: xobjects ? xobjects.keys().length : 0 };
  });
  return { pages, producer: doc.getProducer() };
}

describe('what a file is', () => {
  it('goes by the bytes, not the name', async () => {
    expect(sniffImage(await bytes('photo.jpg'))).toBe('jpg');
    expect(sniffImage(await bytes('transparent.png'))).toBe('png');
    expect(sniffImage(await bytes('sample.webp'))).toBe('webp');
    expect(sniffImage(await bytes('sample.pdf'))).toBeUndefined();
  });

  it('recognises a HEIC photo by its brand, and an AVIF by its own', () => {
    const heic = new Uint8Array([
      0,
      0,
      0,
      24,
      ...new TextEncoder().encode('ftypheic'),
      0,
      0,
      0,
      0,
    ]);
    const avif = new Uint8Array([
      0,
      0,
      0,
      24,
      ...new TextEncoder().encode('ftypavif'),
      0,
      0,
      0,
      0,
    ]);
    expect(sniffImage(heic)).toBe('heic');
    expect(sniffImage(avif)).toBe('avif');
  });

  it('reads the EXIF turn a phone writes', async () => {
    expect(jpegOrientation(await bytes('photo-rotated.jpg'))).toBe(6);
    expect(jpegOrientation(await bytes('photo.jpg'))).toBe(1);
    expect(jpegOrientation(await bytes('transparent.png'))).toBe(1);
  });
});

describe('writing the PDF', () => {
  it('puts each picture on its own page, in order, and names Recast as the producer', async () => {
    const files = await assemble(
      [
        {
          bytes: await bytes('photo.jpg'),
          type: 'jpg',
          layout: layoutPage(400, 300, DEFAULT_SETTINGS),
          stem: 'photo',
        },
        {
          bytes: await bytes('transparent.png'),
          type: 'png',
          layout: layoutPage(240, 160, { ...DEFAULT_SETTINGS, orientation: 'portrait' }),
          stem: 'transparent',
        },
      ],
      'combined',
      'images.pdf',
    );

    expect(files).toHaveLength(1);
    expect(files[0]!.filename).toBe('images.pdf');
    const { pages, producer } = await readPdf(files[0]!.blob);
    expect(producer).toBe('Recast');
    expect(pages).toHaveLength(2);
    // Landscape A4 for the wide photo, portrait for the one asked to be.
    expect(pages[0]!.width).toBeGreaterThan(pages[0]!.height);
    expect(pages[1]!.width).toBeLessThan(pages[1]!.height);
    expect(pages.every((p) => p.images === 1)).toBe(true);
  });

  it('writes one PDF per picture when asked, named after each', async () => {
    const layout = layoutPage(400, 300, { ...DEFAULT_SETTINGS, size: 'fit', margin: 0 });
    const files = await assemble(
      [
        { bytes: await bytes('photo.jpg'), type: 'jpg', layout, stem: 'one' },
        { bytes: await bytes('photo.jpg'), type: 'jpg', layout, stem: 'two' },
      ],
      'separate',
      'unused.pdf',
    );
    expect(files.map((f) => f.filename)).toEqual(['one.pdf', 'two.pdf']);
    const { pages } = await readPdf(files[1]!.blob);
    expect(pages).toEqual([{ width: 300, height: 225, images: 1 }]);
  });

  it('keeps a transparent PNG transparent rather than flattening it', async () => {
    const files = await assemble(
      [
        {
          bytes: await bytes('transparent.png'),
          type: 'png',
          layout: layoutPage(240, 160, DEFAULT_SETTINGS),
          stem: 't',
        },
      ],
      'combined',
      't.pdf',
    );
    const raw = new TextDecoder('latin1').decode(
      new Uint8Array(await files[0]!.blob.arrayBuffer()),
    );
    // pdf-lib carries an alpha channel as a soft mask on the image.
    expect(raw).toMatch(/\/SMask/);
  });

  it('names the combined file after the photo when there is only one', () => {
    expect(combinedFilename(['holiday'])).toBe('holiday.pdf');
    expect(combinedFilename(['a', 'b'])).toBe('images.pdf');
    expect(stemOf('IMG_0042.HEIC')).toBe('IMG_0042');
    expect(stemOf('.jpg')).toBe('image');
  });
});
