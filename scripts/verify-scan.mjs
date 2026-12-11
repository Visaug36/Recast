/**
 * Scan to PDF in a real browser, with the network watched throughout.
 *
 * The unit tests check edge finding, flattening and the filters on synthetic
 * rasters; this drives the screen a person uses. It draws a photo of a tilted
 * page on a dark desk in the browser's own canvas, so the true corners are
 * known, then adds it and a photo with no page in it, checks where the corners
 * landed, moves one with the keyboard, changes the look, makes the PDF and
 * reads it back.
 *
 * Every request the page makes is recorded. The check fails if any of them
 * leaves this origin, is anything but a read (GET or HEAD), carries a body, or
 * asks for something the export does not contain. A scanned exam sheet or a
 * page of notes is as personal as a file gets, so "it stays in the tab" is
 * asserted here rather than promised.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';
import { TRUE_CORNERS as TRUE, drawPhoto as draw } from './scan-scene.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-scan');
mkdirSync(downloads, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ttf': 'font/ttf',
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const missing = [];

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const send404 = () => {
    if (url !== '/favicon.ico') missing.push(url);
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  };
  if (basePath && !(url === basePath || url.startsWith(`${basePath}/`))) return send404();
  let file = join(outDir, basePath ? url.slice(basePath.length) : url);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return send404();
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
  });
  res.end(readFileSync(file));
});

await new Promise((resolve) => server.listen(4176, resolve));
const origin = 'http://localhost:4176';
const base = `${origin}${basePath}`;

const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();

const offOrigin = [];
const uploads = [];
const notGet = [];
const consoleErrors = [];

page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on('request', (request) => {
  const url = request.url();
  if (url.startsWith('data:') || url.startsWith('blob:')) return;
  if (!url.startsWith(origin)) offOrigin.push(`${request.method()} ${url}`);
  if (!['GET', 'HEAD'].includes(request.method()))
    notGet.push(`${request.method()} ${url}`);
  const body = request.postData();
  if (body && body.length > 0)
    uploads.push(`${request.method()} ${url} (${body.length} bytes)`);
});

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

/** Where a corner handle sits, as fractions of the photo. */
async function cornerAt(name) {
  const handle = page.getByRole('button', {
    name: new RegExp(`^${name} corner of the page`),
  });
  const style = await handle.evaluate((el) => [el.style.left, el.style.top]);
  return style.map((v) => parseFloat(v) / 100);
}

async function downloadFrom(button) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    button.click(),
  ]);
  const saved = join(downloads, download.suggestedFilename());
  await download.saveAs(saved);
  return { name: download.suggestedFilename(), bytes: readFileSync(saved) };
}

try {
  // 1. The tool is listed in the Images workspace, and the home tile leads there.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page
    .getByRole('link', { name: /^Images/ })
    .first()
    .click();
  await page.waitForURL(/\/w\/images\/$/, { timeout: 30000 });
  await page.getByRole('link', { name: /^Scan to PDF/ }).click();
  await page.waitForURL(/\/w\/images\/scan\/$/, { timeout: 30000 });
  check('home, then Images, then Scan to PDF', true);

  check(
    'camera input asks for the rear camera',
    (await page.locator('input[type=file][capture="environment"]').count()) === 1,
  );

  // 2. A photo of a page, and a photo of an empty desk.
  const withPage = await draw(page, true);
  const emptyDesk = await draw(page, false);
  await page.setInputFiles('input[type=file]:not([capture])', [
    { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: withPage },
    { name: 'desk.jpg', mimeType: 'image/jpeg', buffer: emptyDesk },
  ]);
  await page
    .getByRole('button', { name: /^Page 2, desk\.jpg/ })
    .waitFor({ timeout: 60000 });
  check('two photos make two pages', true);
  check(
    'a photo with no page says so',
    (await page
      .getByText(/could not find the edges of the page in desk\.jpg/)
      .count()) === 1,
  );

  // 3. The corners found on the first photo are where the page really is.
  await page.getByRole('button', { name: /^Page 1, notes\.jpg/ }).click();
  const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
  let worst = 0;
  for (const [i, name] of names.entries()) {
    const [x, y] = await cornerAt(name);
    worst = Math.max(worst, Math.abs(x - TRUE[i][0]), Math.abs(y - TRUE[i][1]));
  }
  check(
    'every corner found within 2% of the true corner',
    worst <= 0.02,
    `worst ${(worst * 100).toFixed(2)}%`,
  );

  // 4. A corner moves with the keyboard, and the preview is redrawn.
  const before = await cornerAt('Top left');
  await page.getByRole('button', { name: /^Top left corner of the page/ }).focus();
  await page.keyboard.press('Shift+ArrowLeft');
  const after = await cornerAt('Top left');
  check(
    'Shift and an arrow key move a corner',
    Math.abs(before[0] - after[0] - 0.05) < 0.001,
    `${(before[0] * 100).toFixed(1)}% to ${(after[0] * 100).toFixed(1)}%`,
  );
  await page.getByRole('button', { name: 'Back to the found edges' }).click();
  const back = await cornerAt('Top left');
  check('the found edges come back', Math.abs(back[0] - before[0]) < 0.001);
  await page
    .getByRole('img', { name: /notes\.jpg, flattened/ })
    .waitFor({ timeout: 30000 });
  check('the flattened preview is drawn', true);

  // 5. Every look, ending on Enhance, then Enhance on every page. Both pages
  // start on Document, so the button is only enabled once the looks differ.
  const allPages = page.getByRole('button', { name: 'Use this look on every page' });
  check(
    'one look everywhere is off while every page matches',
    await allPages.isDisabled(),
  );
  for (const look of ['Original', 'Grayscale', 'Document', 'Enhance']) {
    await page.getByRole('radio', { name: look, exact: true }).click();
  }
  await allPages.click();
  await page.getByRole('button', { name: /^Page 2, desk\.jpg/ }).click();
  check(
    'the other page takes the same look',
    (await page
      .getByRole('radio', { name: 'Enhance', exact: true })
      .getAttribute('aria-checked')) === 'true',
  );
  await page.getByRole('radio', { name: 'Letter', exact: true }).click();

  // 6. The PDF, read back.
  await page.getByRole('button', { name: 'Make PDF' }).click();
  const pdf = await downloadFrom(
    page.getByRole('button', { name: 'Download PDF' }).first(),
  );
  const doc = await PDFDocument.load(pdf.bytes, { updateMetadata: false });
  const sizes = doc.getPages().map((p) => {
    const { width, height } = p.getSize();
    return `${Math.round(width)}×${Math.round(height)}`;
  });
  check(
    'the PDF has both pages',
    doc.getPageCount() === 2,
    `${pdf.name}, ${doc.getPageCount()} pages`,
  );
  check(
    'the PDF is named for today',
    /^scan-\d{4}-\d{2}-\d{2}\.pdf$/.test(pdf.name),
    pdf.name,
  );
  check(
    'every page is US Letter',
    sizes.every((s) => s === '612×792' || s === '792×612'),
    sizes.join(', '),
  );
} catch (error) {
  check(
    'the run finished',
    false,
    error instanceof Error ? error.message : String(error),
  );
}

const notFound = [...new Set(missing)];
check('no request left this origin', offOrigin.length === 0, offOrigin.join(', '));
check('every request was a read (GET or HEAD)', notGet.length === 0, notGet.join(', '));
check('no request carried a body', uploads.length === 0, uploads.join(', '));
check('every asset was found', notFound.length === 0, notFound.slice(0, 5).join(', '));
if (consoleErrors.length > 0)
  console.log(`Console errors: ${consoleErrors.slice(0, 5).join(' | ')}`);

await browser.close();
server.close();

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed.`);
if (failed > 0) process.exit(1);
