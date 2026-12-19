/**
 * Annotate a PDF, in a real browser against the built site, with the network
 * watched.
 *
 * A PDF is made here with words at known places. The check then uses the
 * tool the way a person would, with the mouse: highlights three words by
 * dragging across them, underlines and strikes out two more, draws with the
 * pen, adds a text box, a sticky note and a picture, pastes a second picture,
 * undoes and redoes, and marks the second page. The download is read back
 * with pdf-lib: every annotation is there, of the right kind, on the right
 * page, over the right words, with the typed text and an appearance of its
 * own. Saving again with the marks locked in leaves only the note as an
 * annotation and paints the rest into the page.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { harness, paste } from './harness.mjs';

const W = 600;
const H = 800;
const SIZE = 20;
const LINES = [
  { text: 'Alpha bravo charlie delta', top: 100 },
  { text: 'Echo foxtrot golf hotel', top: 160 },
  { text: 'India juliett kilo lima', top: 220 },
];
const X = 60;

async function makeLetter() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage([W, H]);
    for (const line of LINES) {
      page.drawText(p === 0 ? line.text : `${line.text} ${p + 1}`, {
        x: X,
        y: H - line.top,
        size: SIZE,
        font,
      });
    }
  }
  const widths = LINES.map((line) => font.widthOfTextAtSize(line.text, SIZE));
  return { bytes: Buffer.from(await doc.save()), widths };
}

/**
 * The middle of a word, as fractions of the page, measured the way the
 * annotator measures: a word's share of its line is its share of the letters.
 */
function middleOf(lineIndex, word, widths) {
  const line = LINES[lineIndex];
  const start = line.text.indexOf(word);
  const each = widths[lineIndex] / line.text.length;
  const x = X + (start + word.length / 2) * each;
  const y = line.top - SIZE * 0.3;
  return { x: x / W, y: y / H, px: x };
}

const { base, page, check, step, save, end } = await harness('annotate', 4183);
const { bytes: letter, widths } = await makeLetter();
const png = readFileSync(join(process.cwd(), 'public', 'icon-192.png'));
const stage = page.getByTestId('annotate-stage');

/**
 * Scrolls a point of the page to the middle of the window, clear of the
 * toolbar that stays at the top, and says where it is now.
 */
async function bring(point) {
  const box = await stage.boundingBox();
  const y = box.y + point.y * box.height;
  await page.evaluate((dy) => window.scrollBy(0, dy), y - 520);
}

async function at(point) {
  const box = await stage.boundingBox();
  return { x: box.x + point.x * box.width, y: box.y + point.y * box.height };
}

async function drag(from, to) {
  await bring({ x: 0, y: (from.y + to.y) / 2 });
  const a = await at(from);
  const b = await at(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

async function tap(point) {
  await bring(point);
  const a = await at(point);
  await page.mouse.click(a.x, a.y);
}

const tool = (name) => page.getByRole('radio', { name, exact: true }).click();
const marksListed = () => page.getByRole('button', { name: /^Remove / }).count();

await step('Opening a PDF', async () => {
  await page.goto(`${base}/w/pdf/annotate/`);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'lecture.pdf', mimeType: 'application/pdf', buffer: letter });
  await stage.waitFor({ timeout: 30000 });
  await page.locator('[data-words="ready"]').waitFor({ timeout: 30000 });
  await page.getByRole('img', { name: 'Page 1' }).waitFor({ timeout: 30000 });
  check('the page and its words are ready to mark', true);
  check(
    'the page does not scroll under a finger while marking',
    (await stage.evaluate((el) => getComputedStyle(el).touchAction)) === 'none',
  );
});

await step('Marking page one', async () => {
  await tool('Highlight');
  await drag(middleOf(0, 'bravo', widths), middleOf(0, 'delta', widths));
  check(
    'dragging across words highlights those words',
    (await page
      .getByRole('button', { name: 'Highlight: bravo charlie delta', exact: true })
      .count()) === 1,
  );

  await tool('Underline');
  await drag(middleOf(1, 'Echo', widths), middleOf(1, 'foxtrot', widths));
  await tool('Strike out');
  await drag(middleOf(1, 'golf', widths), middleOf(1, 'hotel', widths));
  check(
    'underline and strike-out take the words dragged across',
    (await page
      .getByRole('button', { name: 'Underline: Echo foxtrot', exact: true })
      .count()) === 1 &&
      (await page
        .getByRole('button', { name: 'Strike-out: golf hotel', exact: true })
        .count()) === 1,
  );

  await tool('Pen');
  await page.getByRole('radio', { name: 'Red' }).click();
  await drag({ x: 0.2, y: 0.5 }, { x: 0.5, y: 0.55 });

  await tool('Text box');
  await tap({ x: 0.1, y: 0.62 });
  await page.getByLabel('Text box', { exact: true }).fill('Exam on Thursday');

  await tool('Sticky note');
  await tap({ x: 0.85, y: 0.1 });
  await page.getByLabel('Sticky note', { exact: true }).fill('سؤال: chapter 3?');

  await tool('Picture');
  await page.getByTestId('stamp-picker').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await page.getByAltText('The picture to place').waitFor();
  await tap({ x: 0.5, y: 0.8 });
  check('seven marks are listed for page one', (await marksListed()) === 7);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await marksListed();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  check(
    'undo takes the last mark away and redo brings it back',
    undone === 6 && (await marksListed()) === 7,
    `${undone} after undo`,
  );

  // A pasted picture is a picture to place, not a PDF to open.
  await paste(page, [{ name: 'image.png', type: 'image/png', bytes: png }]);
  await page.getByText('Picture ready. Tap the page where it goes.').waitFor();
  await tool('Picture');
  await tap({ x: 0.2, y: 0.9 });
  check('a pasted picture can be placed on the page', (await marksListed()) === 8);
  // Then taken off again with the keyboard: it is chosen, so Delete removes it.
  await stage.focus();
  await page.keyboard.press('Delete');
  check('Delete removes the chosen mark', (await marksListed()) === 7);
});

await step('Marking page two', async () => {
  await page.getByRole('button', { name: 'Next page' }).click();
  await page.getByRole('img', { name: 'Page 2' }).waitFor({ timeout: 30000 });
  await page.locator('[data-words="ready"]').waitFor({ timeout: 30000 });
  await tool('Highlight');
  await drag(middleOf(2, 'India', widths), middleOf(2, 'juliett', widths));
  check('page two keeps its own marks', (await marksListed()) === 1);
});

/** Each page's annotations, as dictionaries. */
async function annotations(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return {
    doc,
    pages: doc.getPages().map((p) => {
      const list = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
      return list ? list.asArray().map((_, i) => list.lookup(i, PDFDict)) : [];
    }),
  };
}

const text = (dict, key) => dict.lookup(PDFName.of(key))?.decodeText?.();
const subtype = (dict) => dict.get(PDFName.of('Subtype')).toString().slice(1);

await step('Saving the marks into the PDF', async () => {
  const button = page.getByRole('button', { name: /^Save with 8 marks$/ });
  await button.click();
  const download = page.getByRole('button', { name: 'Download' });
  await download.waitFor({ timeout: 60000 });
  const out = await save(download);
  check(
    'the file is named for the original',
    out.name === 'lecture-annotated.pdf',
    out.name,
  );
  const { pages } = await annotations(out.bytes);
  const kinds = pages[0].map(subtype);
  check(
    'page one has each kind of annotation',
    JSON.stringify(kinds) ===
      JSON.stringify([
        'Highlight',
        'Underline',
        'StrikeOut',
        'Ink',
        'FreeText',
        'Text',
        'Stamp',
      ]),
    kinds.join(', '),
  );
  check(
    'page two has its highlight',
    pages[1].map(subtype).join() === 'Highlight',
    pages[1].map(subtype).join(),
  );
  const [highlight] = pages[0];
  const quad = highlight.lookup(PDFName.of('QuadPoints'), PDFArray).asArray().map(Number);
  const bravo = middleOf(0, 'bravo', widths).px;
  const delta = middleOf(0, 'delta', widths).px;
  check(
    'the highlight covers bravo to delta on the first line',
    quad[0] < bravo && quad[2] > delta && quad[1] > H - 100 && quad[5] < H - 100,
    quad
      .slice(0, 8)
      .map((v) => v.toFixed(0))
      .join(' '),
  );
  check(
    'the highlight remembers its words',
    text(highlight, 'Contents') === 'bravo charlie delta',
  );
  const byKind = Object.fromEntries(pages[0].map((d) => [subtype(d), d]));
  check(
    'the text box says what was typed',
    text(byKind.FreeText, 'Contents') === 'Exam on Thursday',
  );
  check(
    'the sticky note keeps Arabic as typed',
    text(byKind.Text, 'Contents') === 'سؤال: chapter 3?',
  );
  const ink = byKind.Ink.lookup(PDFName.of('C'), PDFArray).asArray().map(Number);
  check('the pen is red', ink[0] > 0.7 && ink[1] < 0.3, ink.join(' '));
  const every = pages.flat().every((d) => d.lookupMaybe(PDFName.of('AP'), PDFDict));
  check('every annotation carries its own appearance', every);
  const stampAp = byKind.Stamp.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'));
  const images = stampAp.dict
    .lookup(PDFName.of('Resources'), PDFDict)
    .lookup(PDFName.of('XObject'), PDFDict);
  check('the picture is in the stamp', images.keys().length === 1);
  const content = inflateSync(stampAp.getContents()).toString('latin1');
  check('the stamp draws the picture', /\/Im0 Do/.test(content));
});

await step('Locking the marks into the pages', async () => {
  await page.getByLabel('Lock the marks into the pages').check();
  const out = await save(
    await (async () => {
      await page.getByRole('button', { name: /^Save with 8 marks$/ }).click();
      const download = page.getByRole('button', { name: 'Download' });
      await download.waitFor({ timeout: 60000 });
      return download;
    })(),
  );
  const { doc, pages } = await annotations(out.bytes);
  check(
    'only the sticky note is left as an annotation',
    pages[0].map(subtype).join() === 'Text' && pages[1].length === 0,
    pages.map((p) => p.map(subtype).join('+')).join(' / '),
  );
  const xobjects = doc.getPage(0).node.Resources().lookup(PDFName.of('XObject'), PDFDict);
  check(
    'the other marks are painted into page one',
    xobjects.keys().filter((k) => /RecastMark/.test(k.toString())).length === 6,
  );
});

await end();
