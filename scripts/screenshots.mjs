/**
 * After-screenshots of a stage, light and dark, desktop and phone width.
 *
 * Serves the built export like a static host and saves PNGs to
 * docs/screenshots/after/<stage>/. Run after `pnpm build`:
 *
 *   STAGE=stage-b pnpm screenshots
 *
 * The pull-request workflow runs it and uploads the folder, so a stage's
 * screenshots exist even where a browser cannot be installed locally.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SECRET_BOX, letterPdf } from './pdf-scene.mjs';
import { drawPage } from './ocr-scene.mjs';
import { drawPhoto } from './scan-scene.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const fixtures = join(root, 'test', 'fixtures');
const stage = process.env.STAGE ?? 'stage-a';
const shots = join(root, 'docs', 'screenshots', 'after', stage);
mkdirSync(shots, { recursive: true });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ttf': 'font/ttf',
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const notFound = () => {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  };
  if (basePath && !(url === basePath || url.startsWith(`${basePath}/`)))
    return notFound();
  let file = join(outDir, basePath ? url.slice(basePath.length) : url);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return notFound();
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
  });
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(4175, resolve));
const base = `http://localhost:4175${basePath}`;

const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);

const PHOTOS = ['photo.jpg', 'transparent.png', 'sample.webp'].map((n) =>
  join(fixtures, n),
);

const letter = await letterPdf();
const changed = await letterPdf({ extra: 'One added line.' });
const pdfFile = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  narrow: { width: 390, height: 844 },
};

for (const scheme of ['light', 'dark']) {
  for (const [width, viewport] of Object.entries(VIEWPORTS)) {
    const context = await browser.newContext({
      viewport,
      colorScheme: scheme,
      reducedMotion: 'reduce',
      acceptDownloads: true,
    });
    const page = await context.newPage();
    const save = async (name, fullPage = false) => {
      const file = join(shots, `${name}-${scheme}-${width}.png`);
      await page.screenshot({ path: file, fullPage });
      console.log(`saved ${file.replace(`${root}/`, '')}`);
    };

    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await save('home');
    await save('home-full', true);

    await page.keyboard.press('Control+k');
    await page.getByRole('dialog').waitFor({ timeout: 10000 });
    await page.keyboard.type('pdf');
    await save('palette');
    await page.keyboard.press('Escape');

    await page.goto(`${base}/w/word/`, { waitUntil: 'networkidle' });
    await save('workspace-word');

    await page.goto(`${base}/w/images/`, { waitUntil: 'networkidle' });
    await save('workspace-images');

    await page.goto(`${base}/w/images/to-pdf/`, { waitUntil: 'networkidle' });
    await save('images-to-pdf-empty');

    await page.setInputFiles('input[type=file]:not([capture])', PHOTOS);
    await page.getByRole('button', { name: /^Page 3,/ }).waitFor({ timeout: 30000 });
    await page.getByRole('button', { name: 'Square', exact: true }).click();
    await save('images-to-pdf-editing', true);

    await page.getByRole('button', { name: 'Make PDF' }).click();
    await page.getByRole('button', { name: 'Download PDF' }).waitFor({ timeout: 60000 });
    await save('images-to-pdf-done', true);

    // Scan to PDF: empty, editing a page with the corners found, and done.
    await page.goto(`${base}/w/images/scan/`, { waitUntil: 'networkidle' });
    await save('scan-empty');
    await page.setInputFiles('input[type=file]:not([capture])', [
      { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: await drawPhoto(page, true) },
    ]);
    await page
      .getByRole('img', { name: /notes\.jpg, flattened/ })
      .waitFor({ timeout: 60000 });
    await save('scan-editing', true);
    await page.getByRole('radio', { name: 'Original', exact: true }).click();
    await page
      .getByRole('img', { name: /notes\.jpg, flattened/ })
      .waitFor({ timeout: 60000 });
    await save('scan-original', true);
    await page.getByRole('button', { name: 'Make PDF' }).click();
    await page.getByRole('button', { name: 'Download PDF' }).waitFor({ timeout: 60000 });
    await save('scan-done', true);

    // Read text: empty, then a photo read into text.
    await page.goto(`${base}/w/images/read-text/`, { waitUntil: 'networkidle' });
    await save('read-text-empty');
    await page.setInputFiles('input[type=file]', [
      { name: 'letter.png', mimeType: 'image/png', buffer: await drawPage(page) },
    ]);
    await page.getByRole('button', { name: 'Read the text' }).click();
    await page.getByText(/ is ready\.$/).waitFor({ timeout: 180000 });
    await save('read-text-done', true);

    // The image tools: one empty, a batch converted, a crop being moved, a rotate.
    await page.goto(`${base}/w/images/convert/`, { waitUntil: 'networkidle' });
    await save('image-tools-empty');
    await page.setInputFiles('input[type=file]', PHOTOS);
    await page.getByRole('button', { name: 'Convert 3 pictures' }).click();
    await page.getByText('3 pictures are ready.').waitFor({ timeout: 60000 });
    await save('image-convert-done', true);

    await page.goto(`${base}/w/images/compress/`, { waitUntil: 'networkidle' });
    await page.setInputFiles('input[type=file]', PHOTOS);
    await page.getByRole('button', { name: 'Compress 3 pictures' }).click();
    await page.getByText('3 pictures are ready.').waitFor({ timeout: 60000 });
    await save('image-compress-done', true);

    await page.goto(`${base}/w/images/resize/`, { waitUntil: 'networkidle' });
    await page.setInputFiles('input[type=file]', PHOTOS);
    await page.getByRole('radio', { name: 'Fit in a box' }).click();
    await page.getByLabel('Width in pixels').fill('1200');
    await save('image-resize', true);

    await page.goto(`${base}/w/images/crop/`, { waitUntil: 'networkidle' });
    await page.setInputFiles('input[type=file]', PHOTOS);
    await page.getByRole('button', { name: 'Adjust the crop of photo.jpg' }).click();
    await save('image-crop-adjusting', true);

    await page.goto(`${base}/w/images/rotate/`, { waitUntil: 'networkidle' });
    await page.setInputFiles('input[type=file]', PHOTOS);
    await page.getByRole('checkbox', { name: 'Flip across' }).check();
    await save('image-rotate', true);

    // The PDF workspace and its tools.
    await page.goto(`${base}/w/pdf/`, { waitUntil: 'networkidle' });
    await save('workspace-pdf', true);

    await page.goto(`${base}/w/pdf/organize/`, { waitUntil: 'networkidle' });
    await save('pdf-empty');
    await page
      .locator('input[type=file]')
      .setInputFiles(pdfFile('statement.pdf', letter));
    await page
      .getByRole('button', { name: /^Page 3,/ })
      .locator('img')
      .waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: 'Turn page 2 right' }).click();
    await page.getByRole('button', { name: /^Page 3,/ }).click();
    await save('pdf-organize', true);

    await page.goto(`${base}/w/pdf/redact/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles(pdfFile('statement.pdf', letter));
    const sheet = page.locator('[data-box-stage]');
    await sheet.locator('img').waitFor({ timeout: 60000 });
    const r = await sheet.boundingBox();
    if (r) {
      await page.mouse.move(r.x + r.width * SECRET_BOX.x, r.y + r.height * SECRET_BOX.y);
      await page.mouse.down();
      await page.mouse.move(
        r.x + r.width * (SECRET_BOX.x + SECRET_BOX.w),
        r.y + r.height * (SECRET_BOX.y + SECRET_BOX.h),
        { steps: 6 },
      );
      await page.mouse.up();
    }
    await save('pdf-redact', true);
    await page.getByRole('button', { name: /^Redact / }).click();
    await page.getByRole('button', { name: /^Download/ }).waitFor({ timeout: 120000 });
    await save('pdf-redact-done', true);

    await page.goto(`${base}/w/pdf/sign/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles(pdfFile('statement.pdf', letter));
    await page.locator('[data-box-stage] img').waitFor({ timeout: 60000 });
    await page.getByRole('radio', { name: 'Type' }).click();
    await page.getByLabel('Your name, as you sign it').fill('Alex Doe');
    await page.getByRole('button', { name: 'Add a signature' }).click();
    await save('pdf-sign', true);

    await page.goto(`${base}/w/pdf/stamp/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles(pdfFile('statement.pdf', letter));
    await page
      .getByRole('button', { name: 'Add to the PDF' })
      .waitFor({ timeout: 60000 });
    await page.getByRole('radio', { name: 'Text' }).click();
    await save('pdf-stamp', true);

    await page.goto(`${base}/w/pdf/compare/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles([pdfFile('first.pdf', letter), pdfFile('second.pdf', changed)]);
    await page.getByRole('button', { name: 'Compare the text' }).click();
    await page.getByText(/only in first\.pdf/).waitFor({ timeout: 60000 });
    await save('pdf-compare', true);

    await context.close();
  }
}

await browser.close();
server.close();
