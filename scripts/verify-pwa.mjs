/**
 * Installable, offline, and open-with and share-to, checked in a real
 * Chromium against the built site.
 *
 * 1. The manifest: Chrome's own installability check finds nothing wrong, and
 *    every icon it names is a real image of the size it claims.
 * 2. The service worker installs, takes the page, and keeps the engines.
 * 3. Sharing: a real multipart form posted to the share target, the way a
 *    phone's share sheet posts it, lands on the open page and goes to a tool
 *    with the file loaded. The server is checked to have received no post.
 * 4. Opening with Recast: the launch queue hands over a file.
 * 5. A new version: the notice appears, and nothing reloads until Reload.
 * 6. Offline: the server is shut down, and pages, a conversion, a PDF tool,
 *    an image tool and reading text all still work, from the cache alone.
 *
 * Throughout, no request leaves the origin and nothing reaches the server but
 * reads.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';
import { checker, root, serve } from './static-server.mjs';
import { drawPage, found } from './ocr-scene.mjs';
import { readMedia, wavFile } from './media-scene.mjs';

const PORT = 4190;
const fixtures = join(root, 'test', 'fixtures');
const downloads = mkdtempSync(join(tmpdir(), 'recast-pwa-'));
const outDir = join(root, 'out');
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const server = await serve(PORT);
const { origin, base } = server;
const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const { check, finish } = checker();

const offOrigin = [];
const throughWorker = [];
const consoleErrors = [];
context.on('request', (request) => {
  const url = request.url();
  if (url.startsWith('data:') || url.startsWith('blob:')) return;
  if (!url.startsWith(origin)) offOrigin.push(`${request.method()} ${url}`);
  if (request.method() === 'POST') throughWorker.push(request);
});
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

/** What the service worker says it keeps, asked the way the footer asks. */
function status() {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = (e) => resolve(e.data.status);
      reg.active.postMessage({ type: 'status' }, [channel.port2]);
    });
  });
}
const complete = (g) => g.have === g.total;

async function save(button) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    button.click(),
  ]);
  const path = join(downloads, `${Date.now()}-${download.suggestedFilename()}`);
  await download.saveAs(path);
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

function pngSize(bytes) {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

try {
  /* 1. The manifest ------------------------------------------------------- */
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  check(
    'the page links a manifest',
    manifest.url.endsWith('/manifest.webmanifest'),
    manifest.url,
  );
  check(
    'the manifest parses with no errors',
    manifest.errors.length === 0,
    manifest.errors.map((e) => e.message).join('; '),
  );
  const parsed = JSON.parse(manifest.data);
  check(
    'it starts and stays inside the site',
    parsed.start_url === `${basePath}/` && parsed.scope === `${basePath}/`,
  );
  for (const icon of parsed.icons) {
    const file = join(outDir, icon.src.slice(basePath.length));
    const ok = existsSync(file);
    const size = ok ? pngSize(readFileSync(file)) : { width: 0, height: 0 };
    check(
      `icon ${icon.src} is a ${icon.sizes} picture`,
      ok && `${size.width}x${size.height}` === icon.sizes,
    );
  }
  for (const path of ['/w/pdf/merge/', '/matrix/', '/open/']) {
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    check(
      `${path} links the manifest`,
      (await page.locator('link[rel=manifest]').count()) === 1,
    );
  }

  /* 2. The worker installs and keeps the engines ------------------------- */
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  const controlled = await page
    .waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
      timeout: 30000,
    })
    .then(() => true)
    .catch(() => false);
  check('the service worker installs and takes the page', controlled);
  const ready = await page
    .getByTestId('offline-status')
    .filter({ hasText: /^Works offline/ })
    .waitFor({ timeout: 120000 })
    .then(() => true)
    .catch(() => false);
  let kept = await status();
  check(
    'the pages and the engines are kept, and the footer says so',
    ready && complete(kept.shell) && complete(kept.engine),
    `shell ${kept.shell.have}/${kept.shell.total}, engines ${kept.engine.have}/${kept.engine.total}`,
  );
  check(
    'the text reader and CJK fonts wait to be used or asked for',
    kept.ocr.have === 0 && kept.cjk.have === 0,
  );
  const installability = await cdp.send('Page.getInstallabilityErrors');
  check(
    'Chrome finds nothing stopping an install',
    installability.installabilityErrors.length === 0,
    installability.installabilityErrors.map((e) => e.errorId).join(', '),
  );

  /* 3. Share to Recast ---------------------------------------------------- */
  const pdfBytes = [...readFileSync(join(fixtures, 'sample.pdf'))];
  const writes = () =>
    server.requests.filter((r) => !r.startsWith('GET ') && !r.startsWith('HEAD '));
  const writesBefore = writes().length;
  await page.evaluate(
    ({ action, bytes }) => {
      // The share sheet's request: a multipart form posted as a navigation.
      const form = document.createElement('form');
      form.method = 'post';
      form.enctype = 'multipart/form-data';
      form.action = action;
      const input = document.createElement('input');
      input.type = 'file';
      input.name = 'files';
      const list = new DataTransfer();
      list.items.add(
        new File([new Uint8Array(bytes)], 'Shared lease.pdf', {
          type: 'application/pdf',
        }),
      );
      input.files = list.files;
      form.append(input);
      document.body.append(form);
      form.submit();
    },
    { action: `${basePath}/share/`, bytes: pdfBytes },
  );
  await page.waitForURL(/\/open\/\?shared=1$/, { timeout: 30000 });
  await page.getByRole('heading', { name: '1 file ready' }).waitFor({ timeout: 15000 });
  check(
    'a shared PDF lands on the open page',
    (await page.getByText('Shared lease.pdf').count()) === 1,
  );
  const sharePost = throughWorker.find((r) => r.url().endsWith('/share/'));
  const answeredBy = sharePost
    ? (await sharePost.response())?.fromServiceWorker()
    : false;
  check('the service worker answered the share, not a server', answeredBy === true);
  check(
    'the server received nothing but reads',
    writes().length === writesBefore,
    writes()
      .slice(writesBefore, writesBefore + 3)
      .join(', '),
  );
  const leftover = await page.evaluate(
    async () => (await (await caches.open('recast-shared')).keys()).length,
  );
  check('the shared copy is deleted once the page has it', leftover === 0);
  await page.getByRole('button', { name: /^Compress a PDF/ }).click();
  await page.waitForURL(/\/w\/pdf\/compress\/$/);
  check(
    'the chosen tool opens with the shared file loaded',
    await page
      .getByText('Shared lease.pdf')
      .first()
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false),
  );

  /* 3b. Odd shares ------------------------------------------------------- */
  async function share(files) {
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    await page.evaluate(
      ({ action, files }) => {
        const form = document.createElement('form');
        form.method = 'post';
        form.enctype = 'multipart/form-data';
        form.action = action;
        const input = document.createElement('input');
        input.type = 'file';
        input.name = 'files';
        const list = new DataTransfer();
        for (const f of files)
          list.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
        input.files = list.files;
        form.append(input);
        document.body.append(form);
        form.submit();
      },
      { action: `${basePath}/share/`, files },
    );
    await page.waitForURL(/\/open\/\?shared=\d+$/, { timeout: 30000 });
  }

  await share([]);
  check(
    'a share with no files says nothing arrived',
    await page
      .getByRole('heading', { name: 'Nothing arrived to open' })
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false),
  );

  const odd = 'Résumé – 2026 📄.pdf';
  await share([
    { name: odd, type: 'application/pdf', bytes: pdfBytes },
    {
      name: 'photo.jpg',
      type: 'image/jpeg',
      bytes: [...readFileSync(join(fixtures, 'photo.jpg'))],
    },
    { name: 'setup.exe', type: 'application/octet-stream', bytes: [0x4d, 0x5a, 0, 0] },
  ]);
  await page.getByRole('heading', { name: '3 files ready' }).waitFor({ timeout: 15000 });
  check(
    'an accented, emoji name arrives whole',
    (await page.getByText(odd).count()) === 1,
  );
  check(
    'the file Recast cannot open is named as left out',
    (await page.getByText('1 file cannot be opened and will be left out.').count()) === 1,
  );
  const toPhotos = page.getByRole('button', { name: /Images to PDF/ });
  check(
    'the mix is split: each tool says how many it takes',
    (await toPhotos.textContent())?.includes('Takes 1 of the 2 files') === true &&
      (await page.getByRole('button', { name: /Just convert/ }).textContent())?.includes(
        'Takes 1 of the 2 files',
      ) === true,
  );
  await page.getByRole('button', { name: /Just convert/ }).click();
  await page.waitForURL(new RegExp(`${basePath}/$`));
  check(
    'Just convert gets the PDF and only the PDF',
    await page
      .getByText(odd)
      .first()
      .waitFor({ timeout: 15000 })
      .then(async () => (await page.getByText('photo.jpg').count()) === 0)
      .catch(() => false),
  );

  /* 3c. Paste -------------------------------------------------------------- */
  await page.goto(`${base}/w/images/to-pdf/`, { waitUntil: 'networkidle' });
  const jpeg = [...readFileSync(join(fixtures, 'photo.jpg'))];
  await page.evaluate((bytes) => {
    const data = new DataTransfer();
    data.items.add(
      new File([new Uint8Array(bytes)], 'image.png', { type: 'image/jpeg' }),
    );
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true });
    document.body.dispatchEvent(event);
  }, jpeg);
  check(
    'a pasted screenshot lands in Images to PDF with a name of its own',
    await page
      .getByLabel(/^Page 1, Pasted \d+\.jpg\./)
      .first()
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false),
  );

  /* 4. Open with Recast --------------------------------------------------- */
  await page.addInitScript(() => {
    // Chromium has its own launchQueue, and assigning over it does nothing.
    Object.defineProperty(window, 'launchQueue', {
      configurable: true,
      value: {
        setConsumer(fn) {
          window.__launch = fn;
        },
      },
    });
  });
  await page.goto(`${base}/open/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => typeof window.__launch === 'function');
  await page.evaluate(() => {
    const file = new File(['# Minutes\n\nRecast opened this.'], 'minutes.md', {
      type: 'text/markdown',
    });
    window.__launch({ files: [{ getFile: async () => file }] });
  });
  await page.getByText('minutes.md').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: /Just convert/ }).click();
  await page.waitForURL(new RegExp(`${basePath}/$`));
  check(
    'a file opened with Recast arrives in Just convert',
    await page
      .getByText('minutes.md')
      .first()
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false),
  );

  /* 5. A new version ------------------------------------------------------ */
  const swPath = `${basePath}/sw.js`;
  server.overrides.set(
    swPath,
    `${readFileSync(join(outDir, 'sw.js'), 'utf8')}\n// next version\n`,
  );
  await page.goto(`${base}/w/images/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    window.__stillHere = true;
  });
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  const notice = page
    .getByRole('status')
    .filter({ hasText: 'A new version of Recast is ready.' });
  const noticed = await notice
    .waitFor({ timeout: 60000 })
    .then(() => true)
    .catch(() => false);
  check('a new version is announced', noticed);
  check(
    'and nothing reloads by itself',
    await page.evaluate(() => window.__stillHere === true),
  );
  await Promise.all([
    page.waitForEvent('load', { timeout: 30000 }),
    notice.getByRole('button', { name: 'Reload' }).click(),
  ]);
  check('Reload loads it', await page.evaluate(() => window.__stillHere !== true));
  server.overrides.clear();

  /* 6. Offline ------------------------------------------------------------ */
  await page.goto(`${base}/w/images/read-text/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Keep them now/ }).click();
  await page
    .getByTestId('offline-status')
    .filter({ hasText: 'Works offline, every tool included.' })
    .waitFor({ timeout: 180000 })
    .catch(() => undefined);
  kept = await status();
  check(
    'Keep them now keeps the text reader and the fonts',
    complete(kept.ocr) && complete(kept.cjk),
  );
  const scene = await drawPage(page);

  await server.close();
  await context.setOffline(true);
  const before = server.requests.length;

  for (const [path, heading] of [
    ['/', /Convert, combine and fix files/],
    ['/w/pdf/merge/', /Merge PDFs/],
    ['/matrix/', /matrix/i],
  ]) {
    const response = await page.goto(`${base}${path}`).catch(() => null);
    const ok =
      response !== null &&
      (await page
        .getByRole('heading', { name: heading })
        .first()
        .waitFor({ timeout: 10000 })
        .then(() => true)
        .catch(() => false));
    check(`offline: ${path} opens`, ok);
  }
  const bare = await page.goto(`${base}/matrix`).catch(() => null);
  check(
    'offline: /matrix finds /matrix/',
    bare !== null && page.url().endsWith('/matrix/'),
  );
  const missingPage = await page.goto(`${base}/no-such-page/`).catch(() => null);
  check('offline: an unknown page shows the 404 page', missingPage?.status() === 404);

  // A document conversion.
  await page.goto(`${base}/`);
  await page.setInputFiles(
    'input[type=file]:not([capture])',
    join(fixtures, 'sample.md'),
  );
  await page.getByRole('radio', { name: '.docx', exact: true }).first().click();
  await page
    .getByRole('button', { name: /^Convert / })
    .first()
    .click();
  const docx = await page
    .getByRole('button', { name: /^Download/ })
    .first()
    .waitFor({ timeout: 90000 })
    .then(() => save(page.getByRole('button', { name: /^Download/ }).first()))
    .catch(() => null);
  check(
    'offline: Markdown to Word',
    docx !== null && docx.bytes[0] === 0x50 && docx.bytes[1] === 0x4b,
  );

  // A PDF tool.
  await page.goto(`${base}/w/pdf/merge/`);
  await page.locator('input[type=file]').setInputFiles(
    ['first.pdf', 'second.pdf'].map((name) => ({
      name,
      mimeType: 'application/pdf',
      buffer: readFileSync(join(fixtures, 'sample.pdf')),
    })),
  );
  await page.getByRole('button', { name: 'Merge 2 PDFs' }).click();
  const merged = await page
    .getByRole('button', { name: /^Download/ })
    .waitFor({ timeout: 90000 })
    .then(() => save(page.getByRole('button', { name: /^Download/ })))
    .catch(() => null);
  check(
    'offline: merging two PDFs',
    merged !== null && merged.bytes.subarray(0, 5).toString() === '%PDF-',
  );

  // An image tool.
  await page.goto(`${base}/w/images/convert/`);
  await page.setInputFiles('input[type=file]', join(fixtures, 'photo.jpg'));
  await page.getByRole('radio', { name: 'PNG', exact: true }).click();
  await page.getByRole('button', { name: 'Convert 1 picture' }).click();
  const png = await page
    .getByText(/ is ready\.$/)
    .waitFor({ timeout: 90000 })
    .then(() => save(page.getByRole('button', { name: 'Download', exact: true })))
    .catch(() => null);
  check(
    'offline: JPEG to PNG',
    png !== null && png.bytes[1] === 0x50 && png.bytes[2] === 0x4e,
  );

  // Reading text, with the reader kept above.
  await page.goto(`${base}/w/images/read-text/`);
  await page.setInputFiles('input[type=file]', [
    { name: 'letter.png', mimeType: 'image/png', buffer: scene },
  ]);
  await page.getByRole('button', { name: 'Read the text' }).click();
  const read = await page
    .getByText(/ is ready\.$/)
    .waitFor({ timeout: 180000 })
    .then(() => page.getByLabel('The text, to check and edit').inputValue())
    .catch(() => '');
  check(
    'offline: reading text from a photo',
    found(read) === 1,
    `${Math.round(found(read) * 100)}% of words`,
  );

  // v3: annotating a PDF, offline.
  await page.goto(`${base}/w/pdf/annotate/`);
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.pdf',
    mimeType: 'application/pdf',
    buffer: readFileSync(join(fixtures, 'sample.pdf')),
  });
  const annotated = await (async () => {
    await page.locator('[data-words="ready"]').waitFor({ timeout: 60000 });
    await page.getByRole('radio', { name: 'Sticky note', exact: true }).click();
    await page.getByTestId('annotate-stage').focus();
    await page.keyboard.press('Enter');
    await page.getByLabel('Sticky note', { exact: true }).fill('Offline note');
    await page.getByRole('button', { name: 'Save with one mark' }).click();
    await page.getByRole('button', { name: /^Download/ }).waitFor({ timeout: 90000 });
    return save(page.getByRole('button', { name: /^Download/ }));
  })().catch(() => null);
  const noteCount =
    annotated === null
      ? 0
      : await PDFDocument.load(annotated.bytes).then(
          (doc) => doc.getPage(0).node.Annots()?.size() ?? 0,
        );
  check('offline: annotating a PDF', noteCount === 1, `${noteCount} annotations`);

  // v3: a QR code, made and checked offline.
  await page.goto(`${base}/w/qr/make/`);
  await page.getByLabel('Link').fill('example.com');
  check(
    'offline: making a QR code',
    await page
      .locator('[data-scan="scans"]')
      .waitFor({ timeout: 30000 })
      .then(
        () => true,
        () => false,
      ),
  );

  // v3: an MP3 made offline, so LAME's worker came from the install.
  await page.goto(`${base}/w/media/audio/`);
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wavFile(2) });
  const mp3 = await (async () => {
    await page.getByRole('button', { name: 'Make the MP3', exact: true }).click();
    await page.getByTestId('media-result').waitFor({ timeout: 90000 });
    return save(page.getByRole('button', { name: 'Download tone.mp3' }));
  })().catch(() => null);
  const mp3Facts = mp3 ? await readMedia(mp3.bytes).catch(() => null) : null;
  check(
    'offline: making an MP3 from a sound file',
    mp3Facts?.audio?.codec === 'mp3',
    mp3Facts ? `${mp3Facts.duration.toFixed(2)} s` : 'nothing came out',
  );

  // v3: a document written and saved as Word, offline.
  await page.goto(`${base}/w/text/write/`);
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.keyboard.type('Written offline');
  const offlineDoc = await save(page.getByRole('button', { name: 'Save as Word' })).catch(
    () => null,
  );
  check(
    'offline: saving a document as Word',
    offlineDoc !== null && offlineDoc.bytes.includes(Buffer.from('word/document.xml')),
  );

  check('offline: the server was never reached', server.requests.length === before);
} catch (error) {
  check(
    'the run finished',
    false,
    error instanceof Error ? error.message : String(error),
  );
}

check(
  'no request left the origin',
  offOrigin.length === 0,
  offOrigin.slice(0, 3).join(', '),
);
const errors = consoleErrors.filter(
  // Offline, a fetch the page makes on purpose to an address that is not kept
  // is reported by Chrome as an error. Those are the 404 check's own requests.
  (e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e),
);
check('no errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
process.exit(finish() > 0 ? 1 : 0);
