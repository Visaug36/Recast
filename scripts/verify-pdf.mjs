/**
 * Every PDF tool, run in a real browser against the built site, with the
 * network watched the whole time.
 *
 * Each tool gets a PDF made here with pdf-lib, so every word and its place is
 * known, and its download is read back with pdf-lib and pdf.js: the right
 * pages in the right order, the text that should be there and, for
 * redaction, the text that must not be. Redaction is checked three ways: the
 * account number is in the original, it is in no page's text afterwards, and
 * it is nowhere in the file's bytes, while page two keeps its text.
 *
 * The network check is the privacy rule: no request leaves the site, nothing
 * is sent (no POST, PUT or body of any kind), and every asset the tools need,
 * pdf.js's fonts and wasm and qpdf's wasm included, comes from our origin.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';
import {
  SECRET,
  SECRET_BOX,
  drawJpeg,
  formPdf,
  letterPdf,
  pageTexts,
  photoPdf,
} from './pdf-scene.mjs';
import { checker, serve, watchNetwork } from './static-server.mjs';

const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-pdf');
mkdirSync(downloads, { recursive: true });

const { origin, base, missing, close } = await serve(4179);
const { check, finish } = checker();

const browser = await chromium.launch();
const context = await browser.newContext({
  acceptDownloads: true,
  viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
const net = watchNetwork(page, origin);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// What the page and its workers said, so a step that stalls can show why
// rather than only that it timed out.
const said = [];
const listen = (where) => (message) => {
  if (message.type() === 'error' || message.type() === 'warning') {
    said.push(`${where} ${message.type()}: ${message.text()}`.slice(0, 1500));
  }
};
page.on('console', listen('page'));
page.on('worker', (worker) =>
  worker.on('console', listen(`worker ${worker.url().split('/').pop()}`)),
);

/** Prints what the screen and the console said, after a step failed. */
async function explain() {
  const shown = await page
    .locator('[role=alert], [role=status]')
    .allInnerTexts()
    .catch(() => []);
  const body = await page
    .locator('main')
    .innerText()
    .catch(() => '');
  const trouble = body
    .split('\n')
    .filter((line) => /could not|went wrong|was stopped|did not|try again/i.test(line));
  for (const text of [...shown, ...trouble].filter(Boolean)) {
    console.log(`     on screen: ${text.slice(0, 300)}`);
  }
  for (const line of said.slice(-8)) console.log(`     ${line}`);
}

const pdf = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });

/** Opens a tool and hands it files through its picker. */
async function open(slug, files) {
  await page.goto(`${base}/w/pdf/${slug}/`);
  await page.locator('input[type=file]').setInputFiles(files);
}

/** Presses the button that starts the job, then saves what it made. */
async function make(button) {
  await button.click();
  const download = page.getByRole('button', { name: /^Download/ });
  await download.waitFor({ timeout: 120000 });
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    download.click(),
  ]);
  const saved = join(downloads, `${Date.now()}-${file.suggestedFilename()}`);
  await file.saveAs(saved);
  return { name: file.suggestedFilename(), bytes: readFileSync(saved) };
}

const load = (bytes) =>
  PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });

/** Every stream in the file, inflated where it is Flate, as one string. */
function everyStream(bytes) {
  const raw = bytes.toString('latin1');
  let all = raw;
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    try {
      all += inflateSync(bytes.subarray(start, end)).toString('latin1');
    } catch {
      // not Flate, or an image: the raw bytes are already in `all`
    }
  }
  return all;
}

const step = async (name, run) => {
  console.log(`\n${name}`);
  said.length = 0;
  try {
    await run();
  } catch (e) {
    check(`${name} ran to the end`, false, e.message.split('\n')[0]);
    await explain();
  }
};

const letter = await letterPdf();
const twoPages = await letterPdf({ pages: 2, title: 'Appendix' });

await step('The PDF workspace', async () => {
  await page.goto(`${base}/w/pdf/`);
  const heading = page.getByRole('heading', { name: /^\d+ PDF tools$/ });
  await heading.waitFor();
  const said = Number((await heading.textContent()).match(/\d+/)[0]);
  // The 14 tools of its own, and Read text, which it shares with Images.
  const links = await page
    .locator('a[href*="/w/pdf/"], a[href*="/w/images/read-text/"]')
    .evaluateAll((as) => [
      ...new Set(
        as
          .map((a) => new URL(a.href).pathname)
          .filter((p) => /\/w\/(pdf\/[a-z-]+|images\/read-text)\/$/.test(p)),
      ),
    ]);
  check(
    'the heading counts the tools it links',
    said === links.length,
    `${said} said, ${links.length} linked`,
  );
  check(
    'there are 14 PDF tools, and Read text',
    links.filter((p) => p.includes('/w/pdf/')).length === 14 &&
      links.some((p) => p.endsWith('/w/images/read-text/')),
  );
});

await step('Organize', async () => {
  await open('organize', [pdf('statement.pdf', letter)]);
  await page.getByRole('button', { name: 'Remove page 2' }).click();
  await page.getByRole('button', { name: 'Turn page 1 right' }).click();
  const out = await make(page.getByRole('button', { name: 'Save PDF' }));
  const doc = await load(out.bytes);
  check('two pages are left', doc.getPageCount() === 2);
  check('page 1 is turned a quarter', doc.getPage(0).getRotation().angle === 90);
  const texts = await pageTexts(out.bytes);
  check(
    'the pages are one and three',
    /Page one/.test(texts[0]) && /Page three/.test(texts[1]),
  );
});

await step('Merge', async () => {
  await open('merge', [pdf('statement.pdf', letter), pdf('appendix.pdf', twoPages)]);
  const out = await make(page.getByRole('button', { name: 'Merge 2 PDFs' }));
  const texts = await pageTexts(out.bytes);
  check(
    'five pages, in order',
    texts.length === 5 && /Page one/.test(texts[0]) && /Page two/.test(texts[4]),
  );
});

await step('Split', async () => {
  await open('split', [pdf('statement.pdf', letter)]);
  await page.getByRole('radio', { name: 'Every page' }).click();
  const out = await make(page.getByRole('button', { name: 'Split PDF' }));
  const zip = await JSZip.loadAsync(out.bytes);
  const names = Object.keys(zip.files).filter((n) => n.endsWith('.pdf'));
  check('a ZIP of three PDFs', names.length === 3, names.join(', '));
  const one = await zip.file(names.sort()[1]).async('nodebuffer');
  check('each holds one page', (await load(one)).getPageCount() === 1);
});

await step('Compress', async () => {
  const photo = await photoPdf(await drawJpeg(page));
  await open('compress', [pdf('photo.pdf', photo)]);
  const out = await make(page.getByRole('button', { name: /^Compress / }));
  check(
    'the PDF is smaller',
    out.bytes.length < photo.length,
    `${photo.length} to ${out.bytes.length}`,
  );
  check('the sizes are shown', await page.getByText(/% smaller\./).isVisible());
  check('it still has its page', (await load(out.bytes)).getPageCount() === 1);
});

await step('PDF to images', async () => {
  await open('to-images', [pdf('statement.pdf', letter)]);
  await page.getByRole('radio', { name: 'PNG' }).click();
  await page.getByRole('radio', { name: '72' }).click();
  const out = await make(
    page.getByRole('button', { name: 'Make 3 PNG images in a ZIP' }),
  );
  const zip = await JSZip.loadAsync(out.bytes);
  const pngs = Object.keys(zip.files).filter((n) => n.endsWith('.png'));
  check('a ZIP of three PNGs', pngs.length === 3, pngs.join(', '));
  const first = await zip.file(pngs.sort()[0]).async('nodebuffer');
  check(
    'each is a PNG at 72 DPI, 612 wide',
    first.readUInt32BE(16) === 612,
    String(first.readUInt32BE(16)),
  );
});

await step('Page numbers, header and watermark', async () => {
  await open('stamp', [pdf('statement.pdf', letter)]);
  await page.getByRole('checkbox', { name: 'Header' }).check();
  await page.getByLabel('Header text').fill('Quarterly report');
  const out = await make(page.getByRole('button', { name: 'Add to the PDF' }));
  const texts = await pageTexts(out.bytes);
  check(
    'every page has the header',
    texts.every((t) => t.includes('Quarterly report')),
  );
  check('the old text is still there', /Page two/.test(texts[1]));
});

await step('Crop', async () => {
  await open('crop', [pdf('statement.pdf', letter)]);
  await page.getByRole('button', { name: 'Add a crop area' }).click();
  const out = await make(page.getByRole('button', { name: /^Crop \d+ page/ }));
  const doc = await load(out.bytes);
  const crop = doc.getPage(0).getCropBox();
  const media = doc.getPage(0).getMediaBox();
  check(
    'the crop box is inside the page',
    crop.width < media.width && crop.height < media.height,
    `${Math.round(crop.width)} by ${Math.round(crop.height)}`,
  );
});

await step('Sign', async () => {
  await open('sign', [pdf('statement.pdf', letter)]);
  await page.getByRole('radio', { name: 'Type' }).click();
  await page.getByLabel('Your name, as you sign it').fill('Alex Doe');
  await page.getByRole('button', { name: 'Add a signature' }).click();
  const out = await make(page.getByRole('button', { name: 'Sign the PDF' }));
  check(
    'a picture of the signature is in the PDF',
    /\/Subtype\s*\/Image/.test(out.bytes.toString('latin1')),
  );
  check('all three pages are kept', (await load(out.bytes)).getPageCount() === 3);
});

await step('Fill a form', async () => {
  await open('fill', [pdf('form.pdf', await formPdf())]);
  await page.getByLabel('Full name').fill('Alex Doe');
  await page.getByLabel('Subscribe').check();
  await page.getByRole('checkbox', { name: /^Flatten/ }).check();
  const out = await make(page.getByRole('button', { name: 'Save filled PDF' }));
  const doc = await load(out.bytes);
  check('flattened: no fields left', doc.getForm().getFields().length === 0);
  check(
    'the answer is on the page',
    (await pageTexts(out.bytes))[0].includes('Alex Doe'),
  );
});

await step('Redact', async () => {
  const before = await pageTexts(letter);
  check('the original has the account number', before[0].includes(SECRET));
  await open('redact', [pdf('statement.pdf', letter)]);
  const stage = page.locator('[data-box-stage]');
  await stage.locator('img').waitFor({ timeout: 60000 });
  const r = await stage.boundingBox();
  await page.mouse.move(r.x + r.width * SECRET_BOX.x, r.y + r.height * SECRET_BOX.y);
  await page.mouse.down();
  await page.mouse.move(
    r.x + r.width * (SECRET_BOX.x + SECRET_BOX.w),
    r.y + r.height * (SECRET_BOX.y + SECRET_BOX.h),
    { steps: 8 },
  );
  await page.mouse.up();
  const out = await make(page.getByRole('button', { name: /^Redact 1 area on 1 page/ }));
  const after = await pageTexts(out.bytes);
  const digits = SECRET.split(' ')[1];
  check(
    'no page’s text has the account number',
    after.every((t) => !t.includes(digits)),
  );
  check('the bytes do not have it either', !everyStream(out.bytes).includes(digits));
  check('page two keeps its text', /Page two/.test(after[1]));
  check('three pages, as before', after.length === 3);
});

await step('Edit and remove details', async () => {
  await open('metadata', [pdf('statement.pdf', letter)]);
  await page.getByLabel('Title').fill('Renamed');
  let out = await make(page.getByRole('button', { name: 'Save these details' }));
  check('the title is changed', (await load(out.bytes)).getTitle() === 'Renamed');
  await open('metadata', [pdf('statement.pdf', letter)]);
  out = await make(
    page.getByRole('button', { name: 'Remove every detail, for privacy' }),
  );
  const doc = await load(out.bytes);
  check('no title or author is left', !doc.getTitle() && !doc.getAuthor());
});

let locked;
await step('Protect', async () => {
  await open('protect', [pdf('statement.pdf', letter)]);
  await page.getByLabel('Password', { exact: true }).fill('open sesame');
  await page.getByLabel('The password again').fill('open sesame');
  const out = await make(page.getByRole('button', { name: 'Add password' }));
  locked = out.bytes;
  check('the PDF is encrypted', (await load(locked)).isEncrypted);
  check(
    'it opens with the password',
    (await pageTexts(locked, 'open sesame'))[0].includes('Page one'),
  );
});

await step('Unlock', async () => {
  await open('organize', [pdf('locked.pdf', locked)]);
  const pointer = page.getByRole('link', { name: 'unlock it first' });
  check(
    'other tools stop at the password and point to unlock',
    await pointer.waitFor({ timeout: 30000 }).then(
      () => true,
      () => false,
    ),
  );
  await open('unlock', [pdf('locked.pdf', locked)]);
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Remove password' }).click();
  check(
    'a wrong password is said plainly',
    await page
      .getByText('That password is not right')
      .waitFor({ timeout: 60000 })
      .then(
        () => true,
        () => false,
      ),
  );
  await page.getByLabel('Password').fill('open sesame');
  const out = await make(page.getByRole('button', { name: 'Remove password' }));
  check('the password is gone', !(await load(out.bytes)).isEncrypted);
  check('it reads without one', (await pageTexts(out.bytes))[0].includes('Page one'));
});

await step('Compare', async () => {
  const changed = await letterPdf({ extra: 'One added line.' });
  await open('compare', [pdf('first.pdf', letter), pdf('second.pdf', changed)]);
  await page.getByRole('button', { name: 'Compare the text' }).click();
  const summary = page.getByText(/lines? only in first\.pdf, \d+ lines? only/);
  const counted = await summary.waitFor({ timeout: 60000 }).then(
    () => true,
    () => false,
  );
  check('the differences are counted', counted);
  if (!counted) await explain();
  check(
    'the added line is shown',
    await page.getByText('One added line.').first().isVisible(),
  );
});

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
check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
close();
process.exit(finish() > 0 ? 1 : 0);
