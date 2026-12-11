/**
 * PDFs for the browser checks, made with pdf-lib so every word and its place
 * on the page is known, and a way to read the text back out with pdf.js.
 *
 * Shared by verify:pdf, verify:mobile, verify:a11y and the screenshots.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/** The account number the redaction check removes, and where it sits. */
export const SECRET = 'ACCOUNT 4417-2290-1881';
/** A box around SECRET on page 1, as fractions of the page from its top left. */
export const SECRET_BOX = { x: 0.08, y: 0.14, w: 0.7, h: 0.07 };

const LETTER = [612, 792];

/**
 * A letter of `pages` pages. Page 1 carries SECRET at 72, 650; every page
 * says which page it is, so a reorder can be read back.
 */
export async function letterPdf({ pages = 3, title = 'Statement', extra = '' } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor('Recast test');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage(LETTER);
    page.drawText(`Page ${words[i] ?? i + 1}`, { x: 72, y: 720, size: 24, font });
    if (i === 0) {
      page.drawText(SECRET, { x: 72, y: 650, size: 18, font });
      page.drawText('Dear customer, here is your statement.', {
        x: 72,
        y: 600,
        size: 14,
        font,
      });
    } else {
      page.drawText(`Nothing private on page ${i + 1}.`, {
        x: 72,
        y: 600,
        size: 14,
        font,
      });
    }
    if (extra) page.drawText(extra, { x: 72, y: 560, size: 14, font });
  }
  return Buffer.from(await doc.save());
}

/** A one-page form with a text field and a checkbox. */
export async function formPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage(LETTER);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Application', { x: 72, y: 720, size: 24, font });
  const form = doc.getForm();
  const name = form.createTextField('Full name');
  name.addToPage(page, { x: 72, y: 640, width: 300, height: 24 });
  const agree = form.createCheckBox('Subscribe');
  agree.addToPage(page, { x: 72, y: 600, width: 18, height: 18 });
  return Buffer.from(await doc.save());
}

/** A page holding one large photo-like JPEG, which compression can shrink. */
export async function photoPdf(jpeg) {
  const doc = await PDFDocument.create();
  const image = await doc.embedJpg(jpeg);
  const page = doc.addPage(LETTER);
  page.drawImage(image, { x: 36, y: 36, width: 540, height: 720 });
  page.drawRectangle({ x: 0, y: 0, width: 4, height: 4, color: rgb(0, 0, 0) });
  return Buffer.from(await doc.save());
}

/**
 * Draws a 2400 by 3200 photo-like picture in the page's own canvas, as a
 * nearly lossless JPEG: smooth gradients with fine noise, which a balanced
 * re-encode at a lower resolution shrinks a lot.
 */
export async function drawJpeg(page) {
  const base64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2400, 3200);
    const g = canvas.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 2400, 3200);
    sky.addColorStop(0, '#3a6ea5');
    sky.addColorStop(0.5, '#f2c14e');
    sky.addColorStop(1, '#2d6a4f');
    g.fillStyle = sky;
    g.fillRect(0, 0, 2400, 3200);
    const noise = g.getImageData(0, 0, 2400, 3200);
    let seed = 7;
    for (let i = 0; i < noise.data.length; i += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const n = (seed % 24) - 12;
      noise.data[i] += n;
      noise.data[i + 1] += n;
      noise.data[i + 2] += n;
    }
    g.putImageData(noise, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.97 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  });
  return Buffer.from(base64, 'base64');
}

/** The text of each page, read with pdf.js the way a reader or a search would. */
export async function pageTexts(bytes, password) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    password,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  const doc = await task.promise;
  const texts = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const content = await (await doc.getPage(i)).getTextContent();
    texts.push(content.items.map((item) => item.str ?? '').join(' '));
  }
  await task.destroy();
  return texts;
}

/**
 * The letter, made `bytes` long by an unused stream of zeros: big enough to
 * set off the memory warning, while staying quick to read.
 */
export async function bigPdf(bytes) {
  const doc = await PDFDocument.load(await letterPdf());
  const filler = doc.context.stream(new Uint8Array(bytes));
  doc.context.register(filler);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}
