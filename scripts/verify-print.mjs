/**
 * Print layouts, in a real browser against the built site, with the network
 * watched.
 *
 * An eight-page PDF is made here, each page saying which it is in large type.
 * Each layout is run through the interface and its download is read back with
 * pdf.js: which page labels are on which sheet, and on which half, in the
 * order a folded booklet or tarheyyi sheet needs. The backs of a booklet for a
 * printer that flips on the long edge must be turned upside down.
 */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { harness } from './harness.mjs';

async function deck(count) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= count; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`P${i}`, { x: 220, y: 400, size: 96, font });
  }
  return Buffer.from(await doc.save());
}

/** Each sheet's labels, with where they are as shown. */
async function sheets(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  const doc = await task.promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const labels = content.items
      .filter((item) => /^P\d+$/.test(item.str))
      .map((item) => {
        const m = pdfjs.Util.transform(viewport.transform, item.transform);
        return { text: item.str, x: m[4], y: m[5] };
      })
      .sort((a, b) => (Math.abs(a.y - b.y) > 30 ? a.y - b.y : a.x - b.x));
    out.push({
      width: viewport.width,
      height: viewport.height,
      rotate: page.rotate,
      labels,
      left: labels.filter((l) => l.x < viewport.width / 2).map((l) => l.text),
      right: labels.filter((l) => l.x >= viewport.width / 2).map((l) => l.text),
    });
  }
  await task.destroy();
  return out;
}

const { base, page, check, step, save, end } = await harness('print', 4184);
const eight = await deck(8);
const four = await deck(4);

async function open(buffer, name = 'lecture.pdf') {
  await page.goto(`${base}/w/pdf/print/`);
  await page.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'application/pdf',
    buffer,
  });
  await page
    .getByRole('radio', { name: 'Handouts', exact: true })
    .waitFor({ timeout: 30000 });
}

const radio = (name) => page.getByRole('radio', { name, exact: true }).click();

async function make(label) {
  await page.getByRole('button', { name: label }).click();
  const download = page.getByRole('button', { name: 'Download' });
  await download.waitFor({ timeout: 60000 });
  const out = await save(download);
  return { ...out, sheets: await sheets(out.bytes) };
}

await step('Handouts, three to a page with lines', async () => {
  await open(eight);
  await radio('3');
  const out = await make('Make 3 pages to print');
  check(
    'the file is named for the layout',
    out.name === 'lecture-handouts.pdf',
    out.name,
  );
  check(
    'three pages to a page, in order, down the left',
    JSON.stringify(out.sheets.map((s) => s.labels.map((l) => l.text))) ===
      JSON.stringify([
        ['P1', 'P2', 'P3'],
        ['P4', 'P5', 'P6'],
        ['P7', 'P8'],
      ]) && out.sheets.every((s) => s.right.length === 0),
  );
});

await step('Handouts, nine to a page', async () => {
  await open(eight);
  await radio('9');
  await page.getByLabel('Lines beside each page for notes').uncheck();
  const out = await make('Make 1 page to print');
  check(
    'all eight on one page, across then down',
    out.sheets.length === 1 &&
      out.sheets[0].labels.map((l) => l.text).join() === 'P1,P2,P3,P4,P5,P6,P7,P8',
    out.sheets.map((s) => s.labels.map((l) => l.text).join()).join(' / '),
  );
});

await step('Four pages per sheet, down then across', async () => {
  await open(eight);
  await radio('Pages per sheet');
  await radio('Down, then across');
  const out = await make('Make 2 sheets to print');
  const first = out.sheets[0].labels.map((l) => l.text).join();
  check('two sheets', out.sheets.length === 2);
  check('the first reads P1 P3 / P2 P4 by rows', first === 'P1,P3,P2,P4', first);
});

await step('A booklet of eight pages', async () => {
  await open(eight);
  await radio('Booklet');
  await radio('A4 (folds to A5)');
  check(
    'the sheets are shown before printing',
    await page.getByText('Sheet 1, front').isVisible(),
  );
  const out = await make('Make 2 sheets to print');
  const halves = out.sheets.map((s) => `${s.left.join('+')}|${s.right.join('+')}`);
  check(
    'sheets fold into P1 to P8 in order',
    halves.join(' ') === 'P8|P1 P2|P7 P6|P3 P4|P5',
    halves.join(' '),
  );
  check(
    'each side is A4 on its side',
    out.sheets.every((s) => Math.round(s.width) === 842 && Math.round(s.height) === 595),
  );
});

await step('A booklet for a printer that flips on the long edge', async () => {
  await open(eight);
  await radio('Booklet');
  await radio('Long edge');
  const out = await make('Make 2 sheets to print');
  check(
    'the backs are turned upside down',
    out.sheets.map((s) => s.rotate).join() === '0,180,0,180',
    out.sheets.map((s) => s.rotate).join(),
  );
});

await step('The folded sheet (tarheyyi)', async () => {
  await open(four, 'summary.pdf');
  await radio('Folded sheet');
  check(
    'the four sides are named before printing',
    (await page.getByText('Front: page 1').isVisible()) &&
      (await page.getByText('Back: page 4').isVisible()),
  );
  const out = await make('Make 1 sheet to print');
  check(
    'the file is named for the sheet',
    out.name === 'summary-folded-sheet.pdf',
    out.name,
  );
  const halves = out.sheets.map((s) => `${s.left.join('+')}|${s.right.join('+')}`);
  check(
    'outside: back left and front right; inside: inside left and inside right',
    halves.join(' ') === 'P4|P1 P2|P3',
    halves.join(' '),
  );
  check(
    'printed on A3 on its side, two A4 halves',
    out.sheets.every((s) => Math.round(s.width) === 1191 && Math.round(s.height) === 842),
  );
});

await step('Eight pages on one folded sheet', async () => {
  await open(eight);
  await radio('Folded sheet');
  const out = await make('Make 1 sheet to print');
  const halves = out.sheets.map((s) => `${s.left.join('+')}|${s.right.join('+')}`);
  check(
    'two pages to a side, still in reading order',
    halves.join(' ') === 'P7+P8|P1+P2 P3+P4|P5+P6',
    halves.join(' '),
  );
});

await end();
