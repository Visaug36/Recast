/**
 * Odd input on every tool, then every tool offline.
 *
 * 1. Every page that takes a file is given an empty file, a damaged one (random
 *    bytes under the right name), a file of the wrong kind and, on the PDF
 *    tools, a password-locked PDF. Each must answer with a sentence, never a
 *    script error, a raw exception or a blank page.
 * 2. Many at once: 60 pictures into Images to PDF and 55 PDFs into Merge, each
 *    made and read back; 60 pictures handed to the QR reader at once.
 * 3. Very long text: two million characters in the word counter, 5,000 in a
 *    QR code (refused as too long), and a 300 KB paste into the document.
 * 4. Offline: the service worker installs and keeps everything, the server is
 *    shut down, and every page still opens. The main job of each v3 tool, a
 *    conversion and Images to PDF are then done with no network at all.
 *
 * The network is watched throughout: nothing may leave the site or be sent.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { chromium } from 'playwright';
import { checker, root, serve, watchNetwork } from './static-server.mjs';
import { readMedia, wavFile } from './media-scene.mjs';

const fixtures = join(root, 'test', 'fixtures');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-odd');
mkdirSync(downloads, { recursive: true });

const server = await serve(4192);
const { origin, base, missing } = server;
const { check, finish } = checker();
const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);
const context = await browser.newContext({
  acceptDownloads: true,
  viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
const net = watchNetwork(page, origin);
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));

async function saveFrom(button, timeout = 120000) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout }),
    button.click(),
  ]);
  const path = join(downloads, `${Date.now()}-${download.suggestedFilename()}`);
  await download.saveAs(path);
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

async function step(title, run) {
  console.log(`\n${title}`);
  try {
    await run();
  } catch (e) {
    check(`${title} ran to the end`, false, e.message.split('\n')[0]);
  }
}

/** A PDF of plain pages, each with its number on it. */
async function deck(count, label = 'Page') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= count; i++) {
    doc.addPage([595, 842]).drawText(`${label} ${i}`, { x: 72, y: 760, size: 18, font });
  }
  return Buffer.from(await doc.save());
}

/** A PDF locked with a password, made with the same qpdf Recast's Protect uses. */
async function locked() {
  const require = createRequire(import.meta.url);
  const mod = require('@neslinesli93/qpdf-wasm');
  const factory = mod.default ?? mod;
  const q = await factory({ noInitialRun: true, print: () => {}, printErr: () => {} });
  q.FS.writeFile('/in.pdf', await deck(2));
  try {
    q.callMain([
      '--encrypt',
      '--user-password=secret',
      '--owner-password=owner-secret',
      '--bits=256',
      '--',
      '/in.pdf',
      '/out.pdf',
    ]);
  } catch {
    /* Emscripten throws on exit; the file is written by then */
  }
  return Buffer.from(q.FS.readFile('/out.pdf'));
}

/** Every page that takes a file, and the kind of file it expects. */
function filePages() {
  const out = [];
  const walk = (dir, path) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name.startsWith('_') || name === 'recast-worker') continue;
        walk(full, `${path}${name}/`);
      } else if (name === 'index.html') out.push(path);
    }
  };
  walk(join(root, 'out'), '/');
  const kind = (path) =>
    path.startsWith('/w/pdf/')
      ? 'pdf'
      : path.startsWith('/w/images/')
        ? 'png'
        : path.startsWith('/w/media/')
          ? 'mp4'
          : path === '/w/qr/read/'
            ? 'png'
            : path === '/w/text/count/'
              ? 'txt'
              : path === '/w/text/write/'
                ? 'md'
                : path === '/w/word/' || path === '/'
                  ? 'docx'
                  : path === '/w/data/'
                    ? 'xlsx'
                    : path === '/w/powerpoint/'
                      ? 'pptx'
                      : path === '/w/opendocument/'
                        ? 'odt'
                        : path === '/w/ebooks/'
                          ? 'epub'
                          : null;
  return out
    .filter((p) => !['/404/', '/_not-found/', '/open/', '/matrix/'].includes(p))
    .map((path) => ({ path, ext: kind(path) }))
    .filter((p) => p.ext);
}

const MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  mp4: 'video/mp4',
  txt: 'text/plain',
  md: 'text/markdown',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  epub: 'application/epub+zip',
};

/** Words a refusal is made of, in Recast's own copy. */
const ANSWERED =
  /could not|cannot|can't|not a |isn't|is not|are not|empty|damaged|no (picture|sound|pages?|text|qr|code)|password|locked|only|choose|too (big|large|long|much)|nothing|unreadable|unsupported|not supported|doesn't|does not|has no|refus|try |belongs|instead|open it|workspace/i;
/** What must never reach the screen. */
const RAW =
  /TypeError|ReferenceError|RangeError|SyntaxError|undefined is not|Cannot read propert|\[object Object\]|\bNaN\b|at [\w$.]+ \(|stack trace/;

/** Pastes files into the page the way Ctrl or Cmd with V does. */
async function paste(files) {
  await page.evaluate(
    (list) => {
      const data = new DataTransfer();
      for (const { name, type, bytes } of list)
        data.items.add(new File([new Uint8Array(bytes)], name, { type }));
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true }),
      );
    },
    files.map((f) => ({ name: f.name, type: f.mimeType, bytes: [...f.buffer] })),
  );
}

const bodyLines = async () =>
  new Set(
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    )
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
  );

/**
 * Gives a page one file and waits for its answer: a new sentence on screen.
 * Text files are opened, not refused, so for those any answer is fine.
 */
async function give(path, file, { expectRefusal = true } = {}) {
  await page.goto(`${base}${path}`, { waitUntil: 'load' });
  await page.locator('h1').first().waitFor({ timeout: 20000 });
  const before = await bodyLines();
  const errorsBefore = errors.length;
  const input = page.locator('input[type=file]:not([capture])').first();
  if (Array.isArray(file) && !(await input.evaluate((el) => el.multiple))) {
    // A picker that takes one file still takes many by paste or drop.
    await paste(file);
  } else await input.setInputFiles(file);
  let fresh = [];
  const until = Date.now() + 25000;
  while (Date.now() < until) {
    await page.waitForTimeout(500);
    const now = await bodyLines();
    fresh = [...now].filter((l) => !before.has(l));
    if (fresh.some((l) => ANSWERED.test(l))) break;
  }
  const text = fresh.join(' | ');
  // A file of another kind handed on to the tool that takes it (a photo
  // dropped on Word goes to Images to PDF) is an answer too.
  const handedOn = new URL(page.url()).pathname !== new URL(`${base}${path}`).pathname;
  return {
    crashed: errors.length > errorsBefore,
    raw: RAW.test(text),
    answered: !expectRefusal || handedOn || fresh.some((l) => ANSWERED.test(l)),
    blank: !(await page
      .locator('h1')
      .first()
      .isVisible()
      .catch(() => false)),
    text: text.slice(0, 160),
  };
}

const lockedPdf = await locked();
const realPng = readFileSync(join(fixtures, 'transparent.png'));
const realPdf = readFileSync(join(fixtures, 'sample.pdf'));
const PAGES = filePages();

/* 1. Empty, damaged, wrong and locked files on every tool ------------------ */
await step(`Odd files on ${PAGES.length} pages that take a file`, async () => {
  const problems = [];
  const silent = [];
  for (const { path, ext } of PAGES) {
    // Workspace front pages list their tools; only a tool takes a file.
    await page.goto(`${base}${path}`, { waitUntil: 'load' });
    await page.locator('h1').first().waitFor({ timeout: 20000 });
    if ((await page.locator('input[type=file]:not([capture])').count()) === 0) continue;
    const textual = ext === 'txt' || ext === 'md';
    const cases = [
      ['empty', { name: `empty.${ext}`, mimeType: MIME[ext], buffer: Buffer.alloc(0) }],
      [
        'damaged',
        { name: `damaged.${ext}`, mimeType: MIME[ext], buffer: randomBytes(4096) },
      ],
      ext === 'png'
        ? ['wrong kind', { name: 'notes.pdf', mimeType: MIME.pdf, buffer: realPdf }]
        : ['wrong kind', { name: 'photo.png', mimeType: MIME.png, buffer: realPng }],
    ].filter(
      // Read text takes a scanned PDF as well as a photo: a PDF is its own kind.
      ([label]) =>
        !(
          (path === '/w/images/read-text/' || path === '/w/text/write/') &&
          label === 'wrong kind'
        ),
    );
    if (ext === 'pdf' && path !== '/w/pdf/unlock/')
      cases.push([
        'locked',
        { name: 'locked.pdf', mimeType: MIME.pdf, buffer: lockedPdf },
      ]);
    for (const [label, file] of cases) {
      // The QR reader and Images to PDF take a picture of any kind; the
      // document editor and counter open any text; a PDF in an image tool is
      // offered a route, which is an answer too.
      const expectRefusal = !(textual && label !== 'wrong kind');
      const out = await give(path, file, { expectRefusal }).catch((e) => ({
        crashed: true,
        raw: false,
        answered: false,
        blank: true,
        text: e.message.split('\n')[0],
      }));
      if (out.crashed || out.raw || out.blank)
        problems.push(
          `${path} ${label}: ${out.crashed ? 'script error' : out.raw ? 'raw error shown' : 'blank'} (${out.text})`,
        );
      else if (!out.answered)
        silent.push(`${path} ${label} [${out.text || 'nothing new'}]`);
    }
  }
  check(
    'no odd file causes a script error, a raw error on screen or a blank page',
    problems.length === 0,
    problems.slice(0, 5).join(' || '),
  );
  check(
    'every empty, damaged, wrong or locked file is answered with a sentence',
    silent.length === 0,
    silent.slice(0, 8).join(', '),
  );
});

/* 2. Many files at once --------------------------------------------------- */
await step('Sixty pictures into Images to PDF', async () => {
  await page.goto(`${base}/w/images/to-pdf/`);
  const many = Array.from({ length: 60 }, (_, i) => ({
    name: `p${String(i + 1).padStart(2, '0')}.png`,
    mimeType: 'image/png',
    buffer: realPng,
  }));
  await page.setInputFiles('input[type=file]:not([capture])', many);
  await page.getByRole('button', { name: /^Page 60,/ }).waitFor({ timeout: 120000 });
  await page.getByRole('button', { name: 'Make PDF' }).click();
  const out = await saveFrom(
    page.getByRole('button', { name: 'Download PDF' }).first(),
    240000,
  );
  const doc = await PDFDocument.load(out.bytes);
  check(
    'sixty pictures make a sixty-page PDF',
    doc.getPageCount() === 60,
    `${doc.getPageCount()}`,
  );
});

await step('Fifty-five PDFs into Merge', async () => {
  await page.goto(`${base}/w/pdf/merge/`);
  const many = await Promise.all(
    Array.from({ length: 55 }, async (_, i) => ({
      name: `part-${i + 1}.pdf`,
      mimeType: MIME.pdf,
      buffer: await deck(1, `Part ${i + 1}`),
    })),
  );
  await page.locator('input[type=file]').first().setInputFiles(many);
  const button = page.getByRole('button', { name: 'Merge 55 PDFs' });
  await button.waitFor({ timeout: 60000 });
  await button.click();
  const download = page.getByRole('button', { name: /^Download/ });
  await download.waitFor({ timeout: 240000 });
  const out = await saveFrom(download);
  const doc = await PDFDocument.load(out.bytes);
  check('fifty-five PDFs merge into fifty-five pages', doc.getPageCount() === 55);
});

await step('Sixty pictures handed to the QR reader at once', async () => {
  const out = await give(
    '/w/qr/read/',
    Array.from({ length: 60 }, (_, i) => ({
      name: `shot-${i}.png`,
      mimeType: 'image/png',
      buffer: realPng,
    })),
  );
  check(
    'the reader reads one and says so, with no error',
    !out.crashed && !out.raw && out.answered,
    out.text,
  );
});

/* 3. Very long text ------------------------------------------------------- */
await step('Very long text', async () => {
  await page.goto(`${base}/w/text/count/`);
  const long = 'word '.repeat(400_000);
  const started = Date.now();
  await page.getByLabel('Your text').fill(long);
  await page.locator('[data-counting="no"]').waitFor({ timeout: 60000 });
  const words = (await page.getByTestId('count-words').innerText()).replace(/[,\s]/g, '');
  check(
    'two million characters are counted',
    words === '400000',
    `${words} words in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );

  await page.goto(`${base}/w/qr/make/`);
  await page.getByRole('radio', { name: 'Text', exact: true }).click();
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('x'.repeat(5000));
  const refused = await page
    .getByText(/too much for one QR code/i)
    .first()
    .waitFor({ timeout: 30000 })
    .then(
      () => true,
      async () => {
        console.log(
          `     on screen: ${(await page.locator('body').innerText()).slice(0, 600)}`,
        );
        return false;
      },
    );
  check('5,000 characters in a QR code are refused as too long', refused);

  await page.goto(`${base}/w/text/write/`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const doc = page.getByRole('textbox', { name: 'Document' });
  await doc.click();
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.querySelector('[aria-label="Document"]').dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, 'A long line of pasted text. '.repeat(11000));
  const counts = await page.getByTestId('editor-counts').innerText();
  check(
    'a 300 KB paste lands in the document and is counted',
    /66,000 words/.test(counts),
    counts,
  );
});

/* 4. Offline -------------------------------------------------------------- */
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

await step('Offline: the whole site, from the cache alone', async () => {
  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'load' });
  const until = Date.now() + 240000;
  let kept = null;
  while (Date.now() < until) {
    kept = await status();
    if (kept.shell.have === kept.shell.total && kept.engine.have === kept.engine.total)
      break;
    await page.waitForTimeout(1000);
  }
  // Reading text and the CJK fonts are fetched when first used, not on install.
  check(
    'the service worker keeps the app and its engines',
    kept &&
      kept.shell.have === kept.shell.total &&
      kept.engine.have === kept.engine.total,
    JSON.stringify(kept),
  );
  await server.close();
  await context.setOffline(true);

  const all = [];
  const walk = (dir, path) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name.startsWith('_') || name === 'recast-worker') continue;
        walk(full, `${path}${name}/`);
      } else if (name === 'index.html') all.push(path);
    }
  };
  walk(join(root, 'out'), '/');
  const failed = [];
  for (const path of all.filter((p) => p !== '/_not-found/' && p !== '/404/')) {
    const ok = await page
      .goto(`${base}${path}`, { waitUntil: 'load' })
      .then(() => page.locator('h1').first().waitFor({ timeout: 20000 }))
      .then(
        () => true,
        () => false,
      );
    if (!ok) failed.push(path);
  }
  check('every page opens offline', failed.length === 0, failed.slice(0, 6).join(', '));
});

await step('Offline: each tool does its job', async () => {
  // QR: made and read back.
  await page.goto(`${base}/w/qr/make/`);
  await page.getByLabel('Link').fill('example.com/offline');
  await page.locator('[data-scan="scans"]').waitFor({ timeout: 30000 });
  const png = await saveFrom(page.getByRole('button', { name: 'PNG', exact: true }));
  await page.goto(`${base}/w/qr/read/`);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'code.png', mimeType: 'image/png', buffer: png.bytes });
  await page.getByTestId('qr-kind').waitFor({ timeout: 30000 });
  check(
    'offline: a QR code is made and read back',
    ((await page.locator('[data-testid="qr-raw"]').textContent()) ?? '').includes(
      'example.com/offline',
    ),
  );

  // Text: counted, written and saved as Word.
  await page.goto(`${base}/w/text/count/`);
  await page.getByLabel('Your text').fill('One two three.');
  await page.locator('[data-counting="no"]').waitFor({ timeout: 10000 });
  check(
    'offline: the word counter counts',
    (await page.getByTestId('count-words').innerText()) === '3',
  );
  await page.goto(`${base}/w/text/write/`);
  await page.getByRole('textbox', { name: 'Document' }).click();
  await page.keyboard.type('Written offline');
  const docx = await saveFrom(
    page.getByRole('button', { name: 'Save as Word', exact: true }),
  );
  const zip = await JSZip.loadAsync(docx.bytes);
  check(
    'offline: a document is saved as Word',
    (await zip.file('word/document.xml').async('string')).includes('Written offline'),
  );

  // PDF: annotated and laid out to print.
  const four = await deck(4);
  await page.goto(`${base}/w/pdf/print/`);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'deck.pdf', mimeType: MIME.pdf, buffer: four });
  await page.getByRole('radio', { name: 'Folded sheet', exact: true }).click();
  await page.getByRole('button', { name: /^Make .* to print$/ }).click();
  const folded = await saveFrom(page.getByRole('button', { name: 'Download' }));
  check(
    'offline: a folded sheet is laid out',
    (await PDFDocument.load(folded.bytes)).getPageCount() === 2,
  );
  await page.goto(`${base}/w/pdf/annotate/`);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'deck.pdf', mimeType: MIME.pdf, buffer: four });
  await page.getByTestId('annotate-stage').waitFor({ timeout: 60000 });
  await page.getByRole('radio', { name: 'Sticky note', exact: true }).click();
  await page.getByTestId('annotate-stage').focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('textbox', { name: 'Sticky note', exact: true })
    .fill('Offline note');
  await page.getByRole('button', { name: /^Save with one mark$/ }).click();
  const marked = await saveFrom(page.getByRole('button', { name: 'Download' }));
  check(
    'offline: a PDF is annotated',
    ((await PDFDocument.load(marked.bytes)).getPage(0).node.Annots()?.size() ?? 0) >= 1,
  );

  // Media: a sound trimmed.
  await page.goto(`${base}/w/media/trim/`);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wavFile(3) });
  await page.getByRole('region', { name: 'Options' }).waitFor({ timeout: 60000 });
  await page.getByLabel('End', { exact: true }).fill('1');
  await page.getByLabel('End', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Trim', exact: true }).click();
  await page.getByTestId('media-result').waitFor({ timeout: 120000 });
  const trimmed = await saveFrom(page.getByRole('button', { name: /^Download / }));
  const facts = await readMedia(trimmed.bytes);
  check('offline: a sound is trimmed', Math.abs(facts.duration - 1) < 0.02);

  // A conversion and Images to PDF.
  await page.goto(`${base}/`);
  await page.setInputFiles(
    'input[type=file]:not([capture])',
    join(fixtures, 'sample.md'),
  );
  await page.getByRole('radio', { name: '.pdf', exact: true }).first().click();
  await page
    .getByRole('button', { name: /^Convert / })
    .first()
    .click();
  const converted = await saveFrom(
    page.getByRole('button', { name: /^Download/ }).first(),
  );
  check(
    'offline: Markdown converts to PDF',
    converted.bytes.subarray(0, 5).toString() === '%PDF-',
  );
  await page.goto(`${base}/w/images/to-pdf/`);
  await page.setInputFiles('input[type=file]:not([capture])', [
    join(fixtures, 'photo.jpg'),
  ]);
  await page.getByRole('button', { name: /^Page 1,/ }).waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Make PDF' }).click();
  const photos = await saveFrom(
    page.getByRole('button', { name: 'Download PDF' }).first(),
  );
  check(
    'offline: a photo becomes a PDF',
    (await PDFDocument.load(photos.bytes)).getPageCount() === 1,
  );
});

/* Privacy ------------------------------------------------------------------ */
console.log('\nPrivacy');
check(
  'no request left the site',
  net.offOrigin.length === 0,
  net.offOrigin.slice(0, 3).join(', '),
);
check(
  'nothing was sent: every request was a read',
  net.notRead.length === 0,
  net.notRead.slice(0, 3).join(', '),
);
check(
  'no request carried a body',
  net.bodies.length === 0,
  net.bodies.slice(0, 3).join(', '),
);
check(
  'every asset was found on our origin',
  missing.length === 0,
  missing.slice(0, 5).join(', '),
);
check('no script errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(finish() > 0 ? 1 : 0);
