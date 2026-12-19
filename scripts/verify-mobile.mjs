/**
 * Images to PDF, Scan to PDF, Read text and the PDF tools on phones: an iPhone on WebKit (Safari's
 * engine, which every iOS browser uses) and a Pixel on Chromium (Chrome on
 * Android), each with the phone's screen, touch and user agent.
 *
 * Desktop Chromium is covered by verify:images and verify:scan; this is the
 * phone half of "works on mobile Safari and Chrome Android". It checks the
 * pages fit the screen, the camera buttons open a chooser that asks for the
 * back camera, both tools make a PDF that reads back, a scan's corners are
 * found and can be dragged, a photo's text is read by the real engine, a PDF can be organized and redacted with the
 * page drawn on the phone's screen, and, on the iPhone, that a batch of
 * photos or a PDF too big for an iOS tab is warned about before it is made. The network is watched the
 * whole time, as in the other checks.
 *
 * What emulation cannot show: the phone's own camera app opening, real
 * memory limits, and HEIC decoding (WebKit on Linux has no HEIC decoder).
 * Those stay in docs/OPEN.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { chromium, devices, webkit } from 'playwright';
import { SECRET, SECRET_BOX, bigPdf, letterPdf, pageTexts } from './pdf-scene.mjs';
import { TRUE_CORNERS, drawPhoto } from './scan-scene.mjs';
import { drawPage, found } from './ocr-scene.mjs';
import { checker, root, serve, watchNetwork } from './static-server.mjs';
import { readMedia, wavFile } from './media-scene.mjs';

const fixtures = join(root, 'test', 'fixtures');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-mobile');
mkdirSync(downloads, { recursive: true });

const PHONES = [
  {
    label: 'iPhone, Safari engine',
    engine: webkit,
    device: devices['iPhone 15'],
    ios: true,
  },
  { label: 'Android, Chrome', engine: chromium, device: devices['Pixel 7'], ios: false },
];

const { origin, base, missing, close } = await serve(4177);
const { check, finish } = checker();

async function readPdf(page, button) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    button.click(),
  ]);
  const saved = join(downloads, `${Date.now()}-${download.suggestedFilename()}`);
  await download.saveAs(saved);
  const bytes = readFileSync(saved);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return { name: download.suggestedFilename(), pages: doc.getPageCount(), bytes };
}

const letter = await letterPdf();
const asPdf = (buffer) => ({
  name: 'statement.pdf',
  mimeType: 'application/pdf',
  buffer,
});

/** No sideways scrolling: the page is no wider than the phone. */
async function fits(page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
}

/** Opens a chooser from a visible button, as a tap on the phone would. */
async function choose(page, buttonName, files) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15000 }),
    page.getByRole('button', { name: buttonName, exact: true }).tap(),
  ]);
  const input = chooser.element();
  const capture = await input.getAttribute('capture');
  const accept = await input.getAttribute('accept');
  await chooser.setFiles(files);
  return { capture, accept, multiple: chooser.isMultiple() };
}

for (const phone of PHONES) {
  console.log(`\n${phone.label}`);
  const browser = await phone.engine.launch();
  const context = await browser.newContext({ ...phone.device, acceptDownloads: true });
  const page = await context.newPage();
  const net = watchNetwork(page, origin);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const tag = (name) => `${phone.label}: ${name}`;

  try {
    // 1. Home, and every page the tools live on, fit the screen.
    for (const path of [
      '/',
      '/w/images/',
      '/w/images/to-pdf/',
      '/w/images/scan/',
      '/w/images/read-text/',
      '/w/images/convert/',
      '/w/images/resize/',
      '/w/images/compress/',
      '/w/images/crop/',
      '/w/images/rotate/',
      '/w/pdf/',
      '/w/pdf/organize/',
      '/w/pdf/redact/',
      '/w/pdf/sign/',
      '/matrix/',
    ]) {
      await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
      check(tag(`${path} fits the screen without sideways scrolling`), await fits(page));
    }

    // 2. Images to PDF from the camera button.
    await page.goto(`${base}/w/images/to-pdf/`, { waitUntil: 'networkidle' });
    const shot = await choose(page, 'Take a photo', [join(fixtures, 'photo.jpg')]);
    check(
      tag('Take a photo asks for the back camera'),
      shot.capture === 'environment' && /image/.test(shot.accept ?? ''),
      `capture=${shot.capture}, accept=${shot.accept}`,
    );
    await page
      .getByRole('button', { name: /^Page 1, photo\.jpg/ })
      .waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: 'Make PDF' }).tap();
    const photoPdf = await readPdf(
      page,
      page.getByRole('button', { name: 'Download PDF' }).first(),
    );
    check(
      tag('Images to PDF makes a PDF that reads back'),
      photoPdf.pages === 1,
      photoPdf.name,
    );
    check(tag('Images to PDF still fits the screen with a page'), await fits(page));

    // 3. Scan to PDF from the camera button.
    await page.goto(`${base}/w/images/scan/`, { waitUntil: 'networkidle' });
    const scan = await choose(page, 'Scan a page', [
      { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: await drawPhoto(page, true) },
    ]);
    check(
      tag('Scan a page asks for the back camera'),
      scan.capture === 'environment' && /image/.test(scan.accept ?? ''),
      `capture=${scan.capture}, accept=${scan.accept}`,
    );
    await page
      .getByRole('img', { name: /notes\.jpg, flattened/ })
      .waitFor({ timeout: 60000 });
    let worst = 0;
    for (const [i, name] of [
      'Top left',
      'Top right',
      'Bottom right',
      'Bottom left',
    ].entries()) {
      const handle = page.getByRole('button', {
        name: new RegExp(`^${name} corner of the page`),
      });
      const [x, y] = await handle.evaluate((el) => [
        parseFloat(el.style.left) / 100,
        parseFloat(el.style.top) / 100,
      ]);
      worst = Math.max(
        worst,
        Math.abs(x - TRUE_CORNERS[i][0]),
        Math.abs(y - TRUE_CORNERS[i][1]),
      );
    }
    check(
      tag('every corner found within 2%'),
      worst <= 0.02,
      `worst ${(worst * 100).toFixed(2)}%`,
    );

    // The corner stage must not scroll the page while a finger drags on it.
    const stage = page
      .getByRole('button', { name: /^Top left corner of the page/ })
      .locator('..');
    check(
      tag('dragging a corner does not scroll the page'),
      (await stage.evaluate((el) => getComputedStyle(el).touchAction)) === 'none',
    );

    // Drag the top-left corner with the pointer, as a finger does.
    const handle = page.getByRole('button', { name: /^Top left corner of the page/ });
    const box = await handle.boundingBox();
    const before = await handle.evaluate((el) => parseFloat(el.style.left));
    if (box) {
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      await handle.dispatchEvent('pointerdown', {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        clientX: cx,
        clientY: cy,
        button: 0,
        buttons: 1,
      });
      await handle.dispatchEvent('pointermove', {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        clientX: cx + 20,
        clientY: cy + 10,
        buttons: 1,
      });
      await handle.dispatchEvent('pointerup', {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        clientX: cx + 20,
        clientY: cy + 10,
        button: 0,
        buttons: 0,
      });
    }
    const after = await handle.evaluate((el) => parseFloat(el.style.left));
    check(
      tag('a corner follows a touch drag'),
      after > before,
      `${before.toFixed(1)}% to ${after.toFixed(1)}%`,
    );

    check(tag('Scan to PDF fits the screen while editing'), await fits(page));
    await page.getByRole('button', { name: 'Make PDF' }).tap();
    const scanPdf = await readPdf(
      page,
      page.getByRole('button', { name: 'Download PDF' }).first(),
    );
    check(
      tag('Scan to PDF makes a PDF that reads back'),
      scanPdf.pages === 1,
      scanPdf.name,
    );

    // 4. Read text on the phone: the real engine, from the chooser a tap opens.
    await page.goto(`${base}/w/images/read-text/`, { waitUntil: 'networkidle' });
    const reading = await choose(page, 'Choose files', [
      { name: 'letter.png', mimeType: 'image/png', buffer: await drawPage(page) },
    ]);
    check(
      tag('Read text takes photos and PDFs, several at once'),
      reading.multiple && /pdf/.test(reading.accept ?? ''),
    );
    await page.getByRole('button', { name: 'Read the text' }).tap();
    await page.getByText(/ is ready\.$/).waitFor({ timeout: 240000 });
    const read = await page.getByLabel('The text, to check and edit').inputValue();
    check(
      tag('Read text reads a photo word for word'),
      found(read) === 1,
      `${Math.round(found(read) * 100)}% of words`,
    );
    check(tag('Read text fits the screen with its result'), await fits(page));

    // 4b. A batch of photos made smaller on the phone, and the ZIP opened.
    await page.goto(`${base}/w/images/compress/`, { waitUntil: 'networkidle' });
    const batch = await choose(page, 'Choose pictures', [
      join(fixtures, 'photo.jpg'),
      join(fixtures, 'transparent.png'),
      join(fixtures, 'sample.webp'),
    ]);
    check(tag('the image tools take several pictures at once'), batch.multiple);
    await page.getByRole('button', { name: 'Compress 3 pictures' }).tap();
    await page.getByText('3 pictures are ready.').waitFor({ timeout: 60000 });
    check(tag('Compress images fits the screen with its results'), await fits(page));
    const [zipped] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.getByRole('button', { name: 'Download all as ZIP' }).tap(),
    ]);
    check(
      tag('the batch downloads as one ZIP'),
      zipped.suggestedFilename() === 'recast-compress.zip',
      zipped.suggestedFilename(),
    );
    await page.goto(`${base}/w/images/crop/`, { waitUntil: 'networkidle' });
    await choose(page, 'Choose pictures', [join(fixtures, 'photo.jpg')]);
    await page.getByRole('button', { name: 'Adjust the crop of photo.jpg' }).tap();
    const cropBox = page.getByRole('group', { name: /Crop of photo\.jpg/ });
    await cropBox.waitFor();
    check(
      tag('moving a crop does not scroll the page'),
      (await cropBox.evaluate((el) => getComputedStyle(el.parentElement).touchAction)) ===
        'none' ||
        (await cropBox.evaluate((el) => getComputedStyle(el).touchAction)) === 'none',
    );
    check(tag('Crop images fits the screen while adjusting'), await fits(page));

    // 5. A PDF organized on the phone: a page removed with a tap.
    await page.goto(`${base}/w/pdf/organize/`, { waitUntil: 'networkidle' });
    await page.locator('input[type=file]').setInputFiles(asPdf(letter));
    await page.getByRole('button', { name: 'Remove page 2' }).tap();
    check(tag('Organize fits the screen with its pages'), await fits(page));
    await page.getByRole('button', { name: 'Save PDF' }).tap();
    const organized = await readPdf(page, page.getByRole('button', { name: 'Download' }));
    check(tag('Organize makes a PDF without the removed page'), organized.pages === 2);

    // 6. Redaction on the phone: the box drawn over the account number.
    await page.goto(`${base}/w/pdf/redact/`, { waitUntil: 'networkidle' });
    await page.locator('input[type=file]').setInputFiles(asPdf(letter));
    const sheet = page.locator('[data-box-stage]');
    await sheet.locator('img').waitFor({ timeout: 60000 });
    check(
      tag('drawing a box does not scroll the page'),
      (await sheet.evaluate((el) => getComputedStyle(el).touchAction)) === 'none',
    );
    check(tag('Redact fits the screen with the page drawn'), await fits(page));
    const r = await sheet.boundingBox();
    if (r) {
      await page.mouse.move(r.x + r.width * SECRET_BOX.x, r.y + r.height * SECRET_BOX.y);
      await page.mouse.down();
      await page.mouse.move(
        r.x + r.width * (SECRET_BOX.x + SECRET_BOX.w),
        r.y + r.height * (SECRET_BOX.y + SECRET_BOX.h),
        { steps: 8 },
      );
      await page.mouse.up();
    }
    await page.getByRole('button', { name: /^Redact 1 area on 1 page/ }).tap();
    const redacted = await readPdf(page, page.getByRole('button', { name: 'Download' }));
    const texts = await pageTexts(redacted.bytes);
    const digits = SECRET.split(' ')[1];
    check(
      tag('Redact removes the account number on a phone'),
      texts.length === 3 && texts.every((t) => !t.includes(digits)),
    );

    // 8. Annotate a PDF with a finger: the pen draws, the page does not
    // scroll under it, and the saved PDF has the drawing in it.
    await page.goto(`${base}/w/pdf/annotate/`, { waitUntil: 'networkidle' });
    await page.locator('input[type=file]').setInputFiles(asPdf(letter));
    const marking = page.getByTestId('annotate-stage');
    await page.locator('[data-words="ready"]').waitFor({ timeout: 60000 });
    await page.getByRole('radio', { name: 'Pen', exact: true }).tap();
    check(
      tag('the annotator keeps the page still under a finger'),
      (await marking.evaluate((el) => getComputedStyle(el).touchAction)) === 'none',
    );
    const area = await marking.boundingBox();
    const touch = (type, x, y) =>
      marking.dispatchEvent(type, {
        pointerId: 7,
        pointerType: 'touch',
        isPrimary: true,
        clientX: area.x + x * area.width,
        clientY: area.y + y * area.height,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
      });
    await touch('pointerdown', 0.2, 0.5);
    for (const t of [0.1, 0.2, 0.3, 0.4, 0.5])
      await touch('pointermove', 0.2 + t, 0.5 + t / 4);
    await touch('pointerup', 0.7, 0.62);
    check(
      tag('a finger draws with the pen'),
      (await page.getByRole('button', { name: 'Pen drawing', exact: true }).count()) ===
        1,
    );
    check(tag('the annotator fits the screen'), await fits(page));
    await page.getByRole('button', { name: /^Save with one mark$/ }).tap();
    const marked = await readPdf(page, page.getByRole('button', { name: 'Download' }));
    const annots = await PDFDocument.load(marked.bytes).then(
      (doc) => doc.getPage(0).node.Annots()?.size() ?? 0,
    );
    check(
      tag('the drawing is saved into the PDF'),
      annots === 1,
      `${annots} annotations`,
    );

    // 9. Print layouts: the folded sheet on a phone.
    await page.goto(`${base}/w/pdf/print/`, { waitUntil: 'networkidle' });
    await page.locator('input[type=file]').setInputFiles(asPdf(letter));
    await page.getByRole('radio', { name: 'Folded sheet', exact: true }).tap();
    check(tag('print layouts fit the screen'), await fits(page));
    await page.getByRole('button', { name: 'Make 1 sheet to print' }).tap();
    const folded = await readPdf(page, page.getByRole('button', { name: 'Download' }));
    check(
      tag('the folded sheet is two sides'),
      folded.pages === 2,
      `${folded.pages} pages`,
    );

    // 10. QR Studio on a phone: a code is made and checked, and fits.
    await page.goto(`${base}/w/qr/make/`, { waitUntil: 'networkidle' });
    await page.getByLabel('Link').fill('example.com');
    const qrChecked = await page
      .locator('[data-scan="scans"]')
      .waitFor({ timeout: 30000 })
      .then(
        () => true,
        () => false,
      );
    check(tag('a QR code is made and checked to scan'), qrChecked);
    check(tag('the QR maker fits the screen'), await fits(page));
    await page.goto(`${base}/w/qr/read/`, { waitUntil: 'networkidle' });
    check(tag('the QR reader fits the screen'), await fits(page));

    // 11. Media on a phone: a sound file into an MP3 with taps, read back.
    // MP3 runs on Recast's own WASM, so it works where WebCodecs does not.
    await page.goto(`${base}/w/media/audio/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wavFile(2) });
    await page.getByRole('button', { name: 'Make the MP3', exact: true }).tap();
    await page.getByTestId('media-result').waitFor({ timeout: 120000 });
    check(tag('the Media tool fits the screen with its result'), await fits(page));
    const [sound] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.getByRole('button', { name: 'Download tone.mp3' }).tap(),
    ]);
    const soundPath = join(downloads, `${Date.now()}-${sound.suggestedFilename()}`);
    await sound.saveAs(soundPath);
    const soundFacts = await readMedia(readFileSync(soundPath));
    check(
      tag('a WAV becomes an MP3 of the same length'),
      soundFacts.audio?.codec === 'mp3' && Math.abs(soundFacts.duration - 2) < 0.15,
      `${soundFacts.audio?.codec}, ${soundFacts.duration.toFixed(2)} s`,
    );

    // 12. Utilities on a phone: words counted as typed, and a document written
    // with taps and saved as Word.
    await page.goto(`${base}/w/text/count/`, { waitUntil: 'networkidle' });
    await page.getByLabel('Your text').fill('One two three. Four five.');
    await page.locator('[data-counting="no"]').waitFor({ timeout: 10000 });
    check(
      tag('the word counter counts on a phone'),
      (await page.getByTestId('count-words').innerText()) === '5',
    );
    check(tag('the word counter fits the screen'), await fits(page));
    await page.goto(`${base}/w/text/write/`, { waitUntil: 'networkidle' });
    await page.getByRole('textbox', { name: 'Document' }).tap();
    await page.getByRole('button', { name: 'Heading 1', exact: true }).tap();
    await page.keyboard.type('Phone notes');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Written with a thumb.');
    check(tag('the document editor fits the screen'), await fits(page));
    const [word] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.getByRole('button', { name: 'Save as Word' }).tap(),
    ]);
    const wordPath = join(downloads, `${Date.now()}-${word.suggestedFilename()}`);
    await word.saveAs(wordPath);
    const wordXml = readFileSync(wordPath).includes(Buffer.from('word/document.xml'));
    check(tag('a document written on a phone saves as Word'), wordXml);

    // 7. iPhone only: a batch too big for an iOS tab is warned about first.
    if (phone.ios) {
      await page.goto(`${base}/w/images/to-pdf/`, { waitUntil: 'networkidle' });
      // One 25-megapixel photo of noise, which JPEG cannot shrink, added four
      // times: about 200 MB to draw plus the photos themselves, past the
      // 350 MB an iOS tab is assumed to have.
      const big = await page.evaluate(async () => {
        const canvas = new OffscreenCanvas(5000, 5000);
        const g = canvas.getContext('2d');
        const tile = g.createImageData(500, 500);
        for (let i = 0; i < tile.data.length; i += 1) tile.data[i] = Math.random() * 255;
        for (let y = 0; y < 5000; y += 500)
          for (let x = 0; x < 5000; x += 500) g.putImageData(tile, x, y);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.97 });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000)
          s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
      });
      // Written to disk: Playwright will not pass a buffer this size directly.
      const buffer = Buffer.from(big, 'base64');
      const files = [1, 2, 3, 4].map((n) => {
        const path = join(downloads, `big-${n}.jpg`);
        writeFileSync(path, buffer);
        return path;
      });
      await page.setInputFiles('input[type=file]:not([capture])', files);
      await page.getByRole('button', { name: /^Page 4,/ }).waitFor({ timeout: 120000 });
      const note = page
        .getByRole('note')
        .filter({ hasText: 'may be too much for this browser' });
      const text = (await note.count()) > 0 ? await note.first().textContent() : '';
      check(
        tag('a batch too big for an iPhone is warned about before it is made'),
        /iPhone or iPad gives a tab far less/.test(text ?? ''),
        `${(buffer.length / 1e6).toFixed(1)} MB per photo`,
      );
      check(
        tag('the warning does not stop the PDF'),
        await page.getByRole('button', { name: 'Make PDF' }).isEnabled(),
      );

      // And a PDF: 80 MB to organize can need far more than an iOS tab has.
      const bigPath = join(downloads, 'big.pdf');
      writeFileSync(bigPath, await bigPdf(80e6));
      await page.goto(`${base}/w/pdf/organize/`, { waitUntil: 'networkidle' });
      await page.locator('input[type=file]').setInputFiles(bigPath);
      const pdfNote = page
        .getByRole('note')
        .filter({ hasText: 'may be too much for this browser' });
      const said = await pdfNote
        .first()
        .waitFor({ timeout: 120000 })
        .then(
          () => pdfNote.first().textContent(),
          () => '',
        );
      check(
        tag('a PDF too big for an iPhone is warned about before it is worked on'),
        /iPhone or iPad gives a tab far less/.test(said ?? ''),
      );
      check(
        tag('the warning does not stop the PDF'),
        await page.getByRole('button', { name: 'Save PDF' }).isEnabled(),
      );
    }
  } catch (error) {
    check(
      tag('the run finished'),
      false,
      error instanceof Error ? error.message.split('\n')[0] : String(error),
    );
  }

  check(
    tag('no request left this origin'),
    net.offOrigin.length === 0,
    net.offOrigin.join(', '),
  );
  check(
    tag('every request was a read (GET or HEAD)'),
    net.notRead.length === 0,
    net.notRead.join(', '),
  );
  check(tag('no request carried a body'), net.bodies.length === 0, net.bodies.join(', '));
  check(tag('no script errors'), errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

const notFound = [...new Set(missing)];
check('every asset was found', notFound.length === 0, notFound.slice(0, 5).join(', '));
close();
if (finish() > 0) process.exit(1);
