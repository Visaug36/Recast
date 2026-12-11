/**
 * Read text (OCR) in a real browser, with the network watched throughout.
 *
 * The unit tests run the same Tesseract build in Node. This runs it where a
 * person does: the engine and the English model are fetched from this site,
 * the page is read in the worker, and each of the three results is downloaded
 * and read back. The picture is drawn in the browser's own canvas from known
 * sentences, so what the reader should find is known word for word.
 *
 * Every request, the worker's included, is recorded. The check fails if any
 * of them leaves this origin, is anything but a read (GET or HEAD), or carries
 * a body. A scanned letter or ID is as personal as a file gets, so "it stays
 * in the tab" is asserted here rather than promised.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';
import { drawPage, found } from './ocr-scene.mjs';
import { checker, serve, watchNetwork } from './static-server.mjs';

const require = createRequire(import.meta.url);
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-ocr');
mkdirSync(downloads, { recursive: true });

/** A scanned PDF: the picture alone on each page, with no text to select. */
async function scannedPdf(png, pages) {
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(png);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([612, 396]);
    p.drawImage(image, { x: 0, y: 0, width: 612, height: 396 });
  }
  return Buffer.from(await doc.save());
}

/** The text pdf.js finds on each page, the way a PDF reader's search would. */
async function pageTexts(bytes) {
  const pdfjs = await import(
    pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href
  );
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const texts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    texts.push(content.items.map((item) => item.str ?? '').join(' '));
  }
  await doc.destroy();
  return texts;
}

const { origin, base, missing, close } = await serve(4178);
const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const net = watchNetwork(page, origin);
const { check, finish } = checker();

// The worker's requests, counted at the context so none can be missed.
const fetched = [];
context.on('request', (request) => {
  const url = request.url();
  if (url.startsWith('data:') || url.startsWith('blob:')) return;
  fetched.push(url);
  if (!url.startsWith(origin)) net.offOrigin.push(`${request.method()} ${url}`);
  if (!['GET', 'HEAD'].includes(request.method()))
    net.notRead.push(`${request.method()} ${url}`);
  const body = request.postData();
  if (body && body.length > 0)
    net.bodies.push(`${request.method()} ${url} (${body.length} bytes)`);
});
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

async function downloadFrom(button) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    button.click(),
  ]);
  const saved = join(downloads, download.suggestedFilename());
  await download.saveAs(saved);
  return { name: download.suggestedFilename(), bytes: readFileSync(saved) };
}

async function read(output) {
  await page.getByRole('radio', { name: output, exact: true }).click();
  await page.getByRole('button', { name: 'Read the text' }).click();
  await page.getByText(/ is ready\.$/).waitFor({ timeout: 180000 });
}

try {
  // 1. Listed in both workspaces; the Images one leads to it.
  await page.goto(`${base}/w/pdf/`, { waitUntil: 'networkidle' });
  check(
    'the PDF workspace lists Read text',
    (await page.getByRole('link', { name: /^Read text \(OCR\)/ }).count()) > 0,
  );
  await page.goto(`${base}/w/images/`, { waitUntil: 'networkidle' });
  await page
    .getByRole('link', { name: /^Read text \(OCR\)/ })
    .first()
    .click();
  await page.waitForURL(/\/w\/images\/read-text\/$/, { timeout: 30000 });
  check('Images, then Read text', true);

  const png = await drawPage(page);
  const before = fetched.length;

  // 2. A photo to editable text.
  await page.setInputFiles('input[type=file]', [
    { name: 'letter.png', mimeType: 'image/png', buffer: png },
  ]);
  const started = Date.now();
  await page.getByRole('button', { name: 'Read the text' }).click();
  await page
    .getByText(/Getting the English reader ready|Reading page/)
    .first()
    .waitFor();
  check('progress is shown while it reads', true);
  await page.getByText(/ is ready\.$/).waitFor({ timeout: 180000 });
  const box = page.getByLabel('The text, to check and edit');
  const text = await box.inputValue();
  check(
    'the photo reads back word for word',
    found(text) === 1,
    `${Math.round(found(text) * 100)}% of words in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
  const confidence = Number(
    (
      await page.locator('span.font-mono', { hasText: '%' }).first().textContent()
    )?.replace('%', ''),
  );
  check('the confidence is shown and high', confidence >= 80, `${confidence}%`);
  check(
    'a clear page has no low-confidence warning',
    (await page.getByText(/Low confidence/).count()) === 0,
  );

  await box.fill(`${text}\nChecked by hand.`);
  const edited = await downloadFrom(
    page.getByRole('button', { name: 'Download with your edits' }),
  );
  check(
    'the edited text downloads',
    edited.name === 'letter-text.txt' &&
      edited.bytes.toString('utf8').endsWith('Checked by hand.'),
    edited.name,
  );

  const models = fetched
    .slice(before)
    .filter((u) => u.endsWith('/ocr/eng.traineddata.gz')).length;
  const engines = fetched.slice(before).filter((u) => u.endsWith('.wasm')).length;
  check(
    'the model and engine came from this site',
    models === 1 && engines === 1,
    `${models} model, ${engines} engine`,
  );

  // 3. A two-page scanned PDF to a searchable PDF.
  await page.getByRole('button', { name: 'Start over' }).click();
  const scan = await scannedPdf(png, 2);
  await page.setInputFiles('input[type=file]', [
    { name: 'scan.pdf', mimeType: 'application/pdf', buffer: scan },
  ]);
  await read('Searchable PDF');
  const pdf = await downloadFrom(
    page.getByRole('button', { name: 'Download', exact: true }),
  );
  const pdfDoc = await PDFDocument.load(pdf.bytes, { updateMetadata: false });
  const texts = await pageTexts(pdf.bytes);
  check(
    'the searchable PDF keeps both pages at their size',
    pdfDoc.getPageCount() === 2 &&
      pdfDoc.getPages().every((p) => {
        const { width, height } = p.getSize();
        return Math.round(width) === 612 && Math.round(height) === 396;
      }),
    pdf.name,
  );
  check(
    'every page of it can be searched for the words',
    texts.length === 2 && texts.every((t) => found(t) >= 0.95),
    texts.map((t) => `${Math.round(found(t) * 100)}%`).join(', '),
  );
  check(
    'the second reading did not fetch the model again',
    fetched.filter((u) => u.endsWith('/ocr/eng.traineddata.gz')).length === 1,
  );

  // 4. The same scan to Word.
  await read('Word');
  const docx = await downloadFrom(
    page.getByRole('button', { name: 'Download', exact: true }),
  );
  const xml = await (
    await JSZip.loadAsync(docx.bytes)
  )
    .file('word/document.xml')
    .async('string');
  const docText = xml.replace(/<[^>]+>/g, ' ');
  check(
    'the Word file has the words',
    docx.name === 'scan-text.docx' && found(docText) >= 0.95,
    `${docx.name}, ${Math.round(found(docText) * 100)}%`,
  );
  check(
    'the second page starts on a new page in Word',
    (xml.match(/<w:pageBreakBefore\/>/g) ?? []).length === 1,
  );

  // 5. A file that is neither is refused before anything runs.
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.setInputFiles('input[type=file]', [
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('plain words') },
  ]);
  check(
    'a text file is refused with a reason',
    (await page.getByText(/notes\.txt is not a photo or a PDF/).count()) === 1,
  );
} catch (error) {
  check(
    'the run finished',
    false,
    error instanceof Error ? error.message : String(error),
  );
}

const notFound = [...new Set(missing)];
check(
  'no request left this origin',
  net.offOrigin.length === 0,
  net.offOrigin.join(', '),
);
check(
  'every request was a read (GET or HEAD)',
  net.notRead.length === 0,
  net.notRead.join(', '),
);
check('no request carried a body', net.bodies.length === 0, net.bodies.join(', '));
check('every asset was found', notFound.length === 0, notFound.slice(0, 5).join(', '));
if (consoleErrors.length > 0)
  console.log(`Console errors: ${consoleErrors.slice(0, 5).join(' | ')}`);

await browser.close();
close();
if (finish() > 0) process.exit(1);
