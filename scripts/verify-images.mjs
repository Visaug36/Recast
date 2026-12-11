/**
 * Images to PDF in a real browser, with the network watched throughout.
 *
 * The unit tests read PDFs back from the engine; this drives the screen a
 * person uses. It serves the built export the way a static host would, adds
 * four photos, edits one, makes a combined PDF and then one PDF per image, and
 * reads both downloads back. It also drops a photo on the home page and checks
 * that it arrives here.
 *
 * Every request the page makes is recorded. The check fails if any of them
 * leaves this origin, is anything but a read (GET or HEAD), carries a body,
 * or asks for something the export does not contain: photos are the most personal files Recast handles, so "they
 * stay in the tab" is asserted here rather than promised.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const fixtures = join(root, 'test', 'fixtures');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-images');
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

await new Promise((resolve) => server.listen(4174, resolve));
const origin = 'http://localhost:4174';
const base = `${origin}${basePath}`;

// A preinstalled Chromium where the container provides one, Playwright's own
// download everywhere else (CI installs it before this runs).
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
  // Reads only. Next.js checks a route with HEAD before it prefetches it, and
  // HEAD carries no body by definition, so it counts as a read.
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

const PHOTOS = ['photo.jpg', 'photo-rotated.jpg', 'transparent.png', 'sample.webp'].map(
  (name) => join(fixtures, name),
);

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
  // 1. The screen itself.
  await page.goto(`${base}/w/images/to-pdf/`, { waitUntil: 'networkidle' });
  check(
    'camera input asks for the rear camera',
    (await page.locator('input[type=file][capture="environment"]').count()) === 1,
  );
  await page.setInputFiles('input[type=file]:not([capture])', PHOTOS);
  await page.getByRole('button', { name: /^Page 4,/ }).waitFor({ timeout: 30000 });
  check('four photos make four pages', true);

  // Edit the first page: square crop, a quarter turn, a little straighten.
  await page.getByRole('button', { name: 'Square', exact: true }).click();
  await page.getByRole('button', { name: 'Rotate right' }).click();
  await page.locator('#straighten').fill('5');
  const size = await page.getByText(/^\d+ × \d+ px$/).textContent();
  check(
    'the crop reports its size in pixels',
    /^\d+ × \d+ px$/.test(size ?? ''),
    size ?? '',
  );

  // Reorder by keyboard: the last page to the front.
  const last = page.getByRole('button', { name: /^Page 4,/ });
  await last.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Alt+ArrowLeft');
  check(
    'Alt and arrow keys reorder pages',
    (await page.getByRole('button', { name: /^Page 1, sample\.webp/ }).count()) === 1,
  );

  // 2. One combined PDF.
  await page.getByRole('button', { name: 'Make PDF' }).click();
  const combined = await downloadFrom(
    page.getByRole('button', { name: 'Download PDF' }).first(),
  );
  const doc = await PDFDocument.load(combined.bytes, { updateMetadata: false });
  check(
    'combined PDF has one page per photo',
    doc.getPageCount() === 4,
    `${combined.name}, ${doc.getPageCount()} pages`,
  );

  // 3. One PDF per image, zipped.
  await page.getByRole('radio', { name: 'One per image' }).click();
  await page.getByRole('button', { name: 'Make PDF' }).click();
  const zipped = await downloadFrom(
    page.getByRole('button', { name: 'Download all as ZIP' }).first(),
  );
  const zip = await JSZip.loadAsync(zipped.bytes);
  const names = Object.keys(zip.files).filter((n) => n.endsWith('.pdf'));
  check('one per image gives four PDFs in a ZIP', names.length === 4, names.join(', '));

  // 4. A photo dropped on the home page arrives on this screen.
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.setInputFiles('input[type=file]:not([capture])', [PHOTOS[0]]);
  await page.waitForURL(/\/w\/images\/to-pdf\/$/, { timeout: 30000 });
  await page
    .getByRole('button', { name: /^Page 1, photo\.jpg/ })
    .waitFor({ timeout: 30000 });
  check('a photo dropped on the home page is handed over', true);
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
