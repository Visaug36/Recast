/**
 * Every page in every desktop engine, and on a small cheap Android screen.
 *
 * 1. Desktop sweep: Chromium, Firefox and WebKit, each at a small (800 ×
 *    600), medium (1280 × 800) and wide (1920 × 1080) window. Every page of
 *    the built site loads with its heading, without a script error, and fits
 *    the window with no sideways scrolling.
 * 2. Desktop flows in Firefox and WebKit: the main job of each v3 tool, and a
 *    conversion and Images to PDF, done the way a person does them, each
 *    download read back. Chromium runs the same flows, in more depth, in the
 *    other verify:* checks.
 * 3. A small cheap Android phone: a 360 × 640 screen at 2× with touch, its
 *    processor slowed four times. Every page fits, upright and turned
 *    sideways; every button and switch is at least 24 pixels a side (WCAG
 *    2.5.8); and the page lets a person pinch to zoom.
 *
 * Throughout, no request may leave the site and nothing may be sent.
 *
 * What this cannot show is in docs/V3-REVIEW.md, under "Only a real phone".
 */
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import jsQR from 'jsqr';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { chromium, firefox, webkit } from 'playwright';
import { checker, root, serve, watchNetwork } from './static-server.mjs';
import { readMedia, wavFile } from './media-scene.mjs';

const ENGINES = { chromium, firefox, webkit };
const only = process.env.ENGINES?.split(',').filter(Boolean);
const engines = Object.entries(ENGINES).filter(([name]) => !only || only.includes(name));
const fixtures = join(root, 'test', 'fixtures');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-everywhere');
mkdirSync(downloads, { recursive: true });

const { origin, base, missing, close } = await serve(4191);
const { check, finish } = checker();

/** Every page the export holds, as a path from the site's root. */
function pages() {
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
  return out.filter((p) => p !== '/404/' && p !== '/_not-found/').sort();
}
const PAGES = pages();

const SIZES = [
  { label: 'small', width: 800, height: 600 },
  { label: 'medium', width: 1280, height: 800 },
  { label: 'wide', width: 1920, height: 1080 },
];

const fits = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/** Opens a page and says whether it shows its heading. */
async function load(page, path) {
  await page.goto(`${base}${path}`, { waitUntil: 'load', timeout: 60000 });
  const shown = await page
    .locator('h1')
    .first()
    .waitFor({ timeout: 20000 })
    .then(
      () => true,
      () => false,
    );
  // Next prefetches the pages linked from this one. Leaving before those
  // reads finish makes WebKit report each cancelled fetch as an error, which
  // is the test hurrying, not the site failing; a person reads the page first.
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  return shown;
}

function watch(page, label) {
  const net = watchNetwork(page, origin);
  const errors = [];
  page.on('pageerror', (e) => {
    // WebKit reports a fetch cut short by leaving the page as an uncaught
    // error. Next's router prefetches each linked page (sometimes with
    // `?_rsc=`, sometimes the page's own address), so every quick navigation
    // leaves a few. A same-origin fetch cannot fail an access control check
    // for real, so one that names our own origin is the console noise of an
    // abandoned prefetch, and it is the only error left out here.
    if (
      /due to access control checks/.test(e.message) &&
      (e.message.includes('_rsc=') || e.message.includes(origin))
    )
      return;
    errors.push(`${label}: ${e.message}`);
  });
  return { net, errors };
}

const seen = { offOrigin: [], notRead: [], bodies: [], errors: [] };
function collect({ net, errors }) {
  seen.offOrigin.push(...net.offOrigin);
  seen.notRead.push(...net.notRead);
  seen.bodies.push(...net.bodies);
  seen.errors.push(...errors);
}

/* 1. Desktop sweep -------------------------------------------------------- */
for (const [name, engine] of engines) {
  console.log(`\nDesktop ${name}: ${PAGES.length} pages at three window sizes`);
  const browser = await engine.launch();
  for (const size of SIZES) {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const page = await context.newPage();
    const watched = watch(page, `${name} ${size.label}`);
    const broken = [];
    const wide = [];
    for (const path of PAGES) {
      const errorsBefore = watched.errors.length;
      const shown = await load(page, path).catch(() => false);
      if (!shown || watched.errors.length > errorsBefore) broken.push(path);
      if (!(await fits(page).catch(() => false))) wide.push(path);
    }
    check(
      `${name}, ${size.label} window: every page loads with its heading and no script error`,
      broken.length === 0,
      broken.slice(0, 6).join(', '),
    );
    check(
      `${name}, ${size.label} window: every page fits with no sideways scrolling`,
      wide.length === 0,
      wide.slice(0, 6).join(', '),
    );
    collect(watched);
    await context.close();
  }
  await browser.close();
}

/* 2. Desktop flows in Firefox and WebKit ---------------------------------- */
async function deck(count) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= count; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText(`Page ${i} alpha bravo charlie delta`, { x: 72, y: 760, size: 18, font });
  }
  return Buffer.from(await doc.save());
}

async function saveFrom(page, button, timeout = 90000) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout }),
    button.click(),
  ]);
  const path = join(downloads, `${Date.now()}-${download.suggestedFilename()}`);
  await download.saveAs(path);
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

/** Draws a downloaded PNG in the page and reads its code with jsQR here. */
async function decodePng(page, bytes) {
  const drawn = await page.evaluate(async (b64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${b64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1000, image.naturalWidth);
    canvas.height = Math.min(1000, image.naturalHeight);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
    return { w: canvas.width, h: canvas.height, data: Array.from(data) };
  }, bytes.toString('base64'));
  return jsQR(Uint8ClampedArray.from(drawn.data), drawn.w, drawn.h)?.data ?? null;
}

const flowEngines = engines.filter(([name]) => name !== 'chromium');
const four = await deck(4);
const tone = wavFile(3);

for (const [name, engine] of flowEngines) {
  console.log(`\nDesktop ${name}: each tool's main job`);
  const browser = await engine.launch();
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  const watched = watch(page, name);
  const flow = async (title, run) => {
    try {
      await run();
    } catch (e) {
      check(`${name}: ${title}`, false, e.message.split('\n')[0]);
    }
  };

  await flow('QR code made, saved and read back', async () => {
    await page.goto(`${base}/w/qr/make/`);
    await page.getByLabel('Link').fill('example.com/menu');
    await page.locator('[data-scan="scans"]').waitFor({ timeout: 30000 });
    const png = await saveFrom(
      page,
      page.getByRole('button', { name: 'PNG', exact: true }),
    );
    const read = await decodePng(page, png.bytes);
    await page.goto(`${base}/w/qr/read/`);
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'code.png', mimeType: 'image/png', buffer: png.bytes });
    await page.getByTestId('qr-kind').waitFor({ timeout: 30000 });
    check(
      `${name}: a QR code is made, saved and read back`,
      read === 'https://example.com/menu' &&
        (await page.getByTestId('qr-kind').innerText()) === 'A link',
      String(read),
    );
  });

  await flow('word counter', async () => {
    await page.goto(`${base}/w/text/count/`);
    await page.getByLabel('Your text').fill('One two three. Four five.');
    await page.locator('[data-counting="no"]').waitFor({ timeout: 10000 });
    check(
      `${name}: the word counter counts`,
      (await page.getByTestId('count-words').innerText()) === '5',
    );
  });

  await flow('document written and saved', async () => {
    await page.goto(`${base}/w/text/write/`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    const doc = page.getByRole('textbox', { name: 'Document' });
    await doc.click();
    await page.keyboard.type('Hello from the editor');
    const md = await saveFrom(
      page,
      page.getByRole('button', { name: 'Save as Markdown', exact: true }),
    );
    const pdf = await saveFrom(
      page,
      page.getByRole('button', { name: 'Save as PDF', exact: true }),
    );
    check(
      `${name}: a document is written and saved as Markdown and PDF`,
      md.bytes.toString('utf8').includes('Hello from the editor') &&
        pdf.bytes.subarray(0, 5).toString() === '%PDF-',
    );
  });

  await flow('print layout', async () => {
    await page.goto(`${base}/w/pdf/print/`);
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'deck.pdf', mimeType: 'application/pdf', buffer: four });
    await page.getByRole('radio', { name: 'Booklet', exact: true }).click();
    await page.getByRole('button', { name: /^Make .* to print$/ }).click();
    const download = page.getByRole('button', { name: 'Download' });
    await download.waitFor({ timeout: 90000 });
    const out = await saveFrom(page, download);
    const doc = await PDFDocument.load(out.bytes);
    check(`${name}: four pages make a one-sheet booklet`, doc.getPageCount() === 2);
  });

  await flow('annotate', async () => {
    await page.goto(`${base}/w/pdf/annotate/`);
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'deck.pdf', mimeType: 'application/pdf', buffer: four });
    const stage = page.getByTestId('annotate-stage');
    await stage.waitFor({ timeout: 60000 });
    await page.locator('[data-words="ready"]').waitFor({ timeout: 60000 });
    await page.getByRole('radio', { name: 'Pen', exact: true }).click();
    await stage.scrollIntoViewIfNeeded();
    const box = await stage.boundingBox();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.35, {
      steps: 8,
    });
    await page.mouse.up();
    await page.getByRole('button', { name: /^Save with one mark$/ }).click();
    const download = page.getByRole('button', { name: 'Download' });
    await download.waitFor({ timeout: 90000 });
    const out = await saveFrom(page, download);
    const doc = await PDFDocument.load(out.bytes);
    const annots = doc.getPage(0).node.Annots();
    check(`${name}: a pen mark is drawn and saved`, (annots?.size() ?? 0) === 1);
  });

  await flow('trim sound', async () => {
    await page.goto(`${base}/w/media/trim/`);
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone });
    await page.getByRole('region', { name: 'Options' }).waitFor({ timeout: 60000 });
    await page.getByLabel('End', { exact: true }).fill('1.5');
    await page.getByLabel('End', { exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Trim', exact: true }).click();
    await page.getByTestId('media-result').waitFor({ timeout: 120000 });
    const out = await saveFrom(page, page.getByRole('button', { name: /^Download / }));
    const facts = await readMedia(out.bytes);
    check(
      `${name}: a WAV is trimmed to 1.5 s`,
      Math.abs(facts.duration - 1.5) < 0.02,
      `${facts.duration.toFixed(3)} s`,
    );
  });

  await flow('images to PDF', async () => {
    await page.goto(`${base}/w/images/to-pdf/`);
    await page.setInputFiles('input[type=file]:not([capture])', [
      join(fixtures, 'photo.jpg'),
      join(fixtures, 'transparent.png'),
    ]);
    await page.getByRole('button', { name: /^Page 2,/ }).waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: 'Make PDF' }).click();
    const out = await saveFrom(
      page,
      page.getByRole('button', { name: 'Download PDF' }).first(),
      120000,
    );
    const doc = await PDFDocument.load(out.bytes);
    check(`${name}: two pictures make a two-page PDF`, doc.getPageCount() === 2);
  });

  await flow('converter', async () => {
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
    const button = page.getByRole('button', { name: /^Download/ }).first();
    await button.waitFor({ timeout: 90000 });
    const out = await saveFrom(page, button);
    const zip = await JSZip.loadAsync(out.bytes);
    check(
      `${name}: Markdown converts to a Word file`,
      Boolean(zip.file('word/document.xml')),
      out.name,
    );
  });

  collect(watched);
  await browser.close();
}

/* 3. A small cheap Android phone ----------------------------------------- */
if (!only || only.includes('chromium')) {
  console.log(`\nSmall Android phone: ${PAGES.length} pages, 360 × 640, CPU slowed 4×`);
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 11; SM-A022F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const watched = watch(page, 'small phone');
  const broken = [];
  const wide = [];
  const turned = [];
  const small = [];
  let zoomable = true;
  for (const path of PAGES) {
    await page.setViewportSize({ width: 360, height: 640 });
    const errorsBefore = watched.errors.length;
    const shown = await load(page, path).catch(() => false);
    if (!shown || watched.errors.length > errorsBefore) broken.push(path);
    if (!(await fits(page).catch(() => false))) wide.push(path);
    const tiny = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'button, [role="radio"], [role="checkbox"], [role="switch"], input[type="checkbox"], input[type="radio"], select',
        ),
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          if (r.width === 0 || r.height === 0 || style.visibility === 'hidden')
            return false;
          // A control inside a bigger label or row is reached through that.
          const owner = el.closest('label');
          if (owner) {
            const o = owner.getBoundingClientRect();
            if (o.width >= 24 && o.height >= 24) return false;
          }
          return r.width < 24 || r.height < 24;
        })
        .map(
          (el) =>
            `${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 20) || el.tagName}`,
        ),
    );
    if (tiny.length) small.push(`${path} [${tiny.slice(0, 3).join('; ')}]`);
    const meta = await page
      .locator('meta[name=viewport]')
      .getAttribute('content')
      .catch(() => '');
    if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(meta ?? ''))
      zoomable = false;
    await page.setViewportSize({ width: 640, height: 360 });
    if (!(await fits(page).catch(() => false))) turned.push(path);
  }
  check(
    'small phone: every page loads with its heading and no script error',
    broken.length === 0,
    broken.slice(0, 6).join(', '),
  );
  check(
    'small phone: every page fits upright',
    wide.length === 0,
    wide.slice(0, 6).join(', '),
  );
  check(
    'small phone: every page fits turned sideways',
    turned.length === 0,
    turned.slice(0, 6).join(', '),
  );
  check(
    'small phone: every button and switch is at least 24 pixels a side',
    small.length === 0,
    small.slice(0, 4).join(' | '),
  );
  check('small phone: pinch to zoom is allowed on every page', zoomable);
  collect(watched);
  await browser.close();
}

/* Privacy ------------------------------------------------------------------ */
console.log('\nPrivacy');
check(
  'no request left the site',
  seen.offOrigin.length === 0,
  seen.offOrigin.slice(0, 3).join(', '),
);
check(
  'nothing was sent: every request was a read',
  seen.notRead.length === 0,
  seen.notRead.slice(0, 3).join(', '),
);
check(
  'no request carried a body',
  seen.bodies.length === 0,
  seen.bodies.slice(0, 3).join(', '),
);
check(
  'every asset was found on our origin',
  missing.length === 0,
  missing.slice(0, 5).join(', '),
);
check(
  'no script errors anywhere',
  seen.errors.length === 0,
  seen.errors.slice(0, 3).join(' | '),
);
await close();
process.exit(finish() > 0 ? 1 : 0);
