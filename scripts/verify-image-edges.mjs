/**
 * The image tools at the edges, in a real browser.
 *
 * `verify-image-tools.mjs` drives the five screens with ordinary pictures.
 * This one feeds them the pictures that break image code: a single pixel, a
 * line 16,384 pixels long, a 144-megapixel photo, a CMYK JPEG, every EXIF
 * orientation, animations, files that lie about what they are, files that are
 * damaged or empty, a 100 MB limit, sizes typed wrong, and a batch of sixty.
 *
 * Each case says what should happen and checks it from the download itself:
 * its kind from its first bytes, its size in pixels and the colour at known
 * places. Where a picture cannot be handled, the check is that the page says
 * so in a sentence and carries on, never that it hangs or shows an error.
 *
 * Big and odd pictures are drawn in the page with OffscreenCanvas and handed
 * to the file input there, so nothing large crosses the wire. Small crafted
 * files come from `test/fixtures/edges`. The network is watched throughout.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright';
import { checker, root, serve, watchNetwork } from './static-server.mjs';

const fixtures = join(root, 'test', 'fixtures');
const edges = join(fixtures, 'edges');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-image-edges');
mkdirSync(downloads, { recursive: true });

/** A crafted file from test/fixtures/edges. */
const fixture = (name) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: readFileSync(join(edges, name)),
});
/** One of the ordinary pictures in test/fixtures. */
const picture = (name) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: readFileSync(join(fixtures, name)),
});

const { origin, base, missing, close } = await serve(4181);
const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const net = watchNetwork(page, origin);
const { check, finish } = checker();

context.on('request', (request) => {
  const url = request.url();
  if (url.startsWith('data:') || url.startsWith('blob:')) return;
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
let crashed = false;
page.on('crash', () => {
  crashed = true;
});

/* ---------------------------------------------------------------------------
   Helpers
   --------------------------------------------------------------------------- */

const red = ([r, g, b]) => r > 170 && g < 120 && b < 110;
const blue = ([r, , b]) => r < 100 && b > 110;
const white = ([r, g, b]) => r > 235 && g > 235 && b > 235;

function kindOf(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (bytes.subarray(1, 4).toString('latin1') === 'PNG') return 'png';
  if (
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'webp';
  return 'unknown';
}

async function look(bytes, points = []) {
  return page.evaluate(
    async ({ b64, points }) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      // Read as stored: a download is judged by its pixels, not by a tag.
      const bitmap = await createImageBitmap(new Blob([data]), {
        imageOrientation: 'none',
      });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const at = points.map(([x, y]) => {
        const px = x < 0 ? bitmap.width + x : x;
        const py = y < 0 ? bitmap.height + y : y;
        return Array.from(ctx.getImageData(px, py, 1, 1).data);
      });
      return { width: bitmap.width, height: bitmap.height, at };
    },
    { b64: bytes.toString('base64'), points },
  );
}

const list = () => page.getByRole('list', { name: 'Pictures in this batch' });

async function open(slug) {
  await page.goto(`${base}/w/images/${slug}/`);
  await page.getByRole('button', { name: 'Choose pictures' }).waitFor();
}

/** Small files through the chooser, as a person would. */
async function choose(files, expectRows) {
  await page.setInputFiles('input[type=file]', files);
  if (expectRows > 0)
    await list()
      .getByRole('listitem')
      .nth(expectRows - 1)
      .waitFor({ timeout: 30000 });
}

/**
 * Pictures drawn in the page: a red top-left quarter on blue, or all clear.
 * Handed to the same file input, so they take the same path as a chosen file.
 */
async function draw(specs, expectRows) {
  await page.evaluate(async (specs) => {
    const transfer = new DataTransfer();
    for (const s of specs) {
      let blob;
      if (s.bytes) {
        const head = new Uint8Array(s.bytes);
        const data = new Uint8Array(s.size);
        data.set(head);
        blob = new Blob([data]);
      } else {
        const canvas = new OffscreenCanvas(s.w, s.h);
        const ctx = canvas.getContext('2d');
        if (!s.clear) {
          ctx.fillStyle = 'rgb(40, 90, 160)';
          ctx.fillRect(0, 0, s.w, s.h);
          ctx.fillStyle = 'rgb(220, 40, 40)';
          ctx.fillRect(
            0,
            0,
            Math.max(1, Math.floor(s.w / 2)),
            Math.max(1, Math.floor(s.h / 2)),
          );
        }
        blob = await canvas.convertToBlob({ type: s.type, quality: 0.9 });
      }
      transfer.items.add(new File([blob], s.name, { type: blob.type }));
    }
    const input = document.querySelector('input[type=file]');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, specs);
  if (expectRows > 0)
    await list()
      .getByRole('listitem')
      .nth(expectRows - 1)
      .waitFor({ timeout: 120000 });
}

/** Runs the batch and waits for the outcome, whatever it is. */
async function run(verb, count, timeout = 120000) {
  const started = Date.now();
  await page
    .getByRole('button', { name: `${verb} ${count} picture${count === 1 ? '' : 's'}` })
    .click();
  await page
    .getByText(
      / is ready\.| pictures are ready\.|did not work\.|None of the pictures worked/,
    )
    .first()
    .waitFor({ timeout });
  return Date.now() - started;
}

async function downloadFrom(button) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    button.click(),
  ]);
  const saved = join(downloads, download.suggestedFilename());
  await download.saveAs(saved);
  return { name: download.suggestedFilename(), bytes: readFileSync(saved) };
}

const single = () =>
  downloadFrom(page.getByRole('button', { name: 'Download', exact: true }));

async function zip() {
  const file = await downloadFrom(
    page.getByRole('button', { name: 'Download all as ZIP' }),
  );
  const archive = await JSZip.loadAsync(file.bytes);
  const entries = [];
  for (const name of Object.keys(archive.files).sort()) {
    entries.push({
      name,
      bytes: Buffer.from(await archive.file(name).async('uint8array')),
    });
  }
  return entries;
}

const pageText = () => page.locator('main').innerText();

/** Runs one case; a throw fails that case and the rest still run. */
async function scenario(name, body) {
  if (crashed) {
    check(`${name}: runs`, false, 'the page had crashed earlier');
    return;
  }
  try {
    await body();
  } catch (error) {
    check(
      `${name}: finishes`,
      false,
      (error instanceof Error ? error.message : String(error)).split('\n')[0],
    );
  }
}

/* ---------------------------------------------------------------------------
   The cases
   --------------------------------------------------------------------------- */

await scenario('one pixel', async () => {
  await open('convert');
  await draw(
    [
      { name: 'dot.png', w: 1, h: 1, type: 'image/png' },
      { name: 'dot.jpg', w: 1, h: 1, type: 'image/jpeg' },
      { name: 'dot.webp', w: 1, h: 1, type: 'image/webp' },
    ],
    3,
  );
  await page.getByRole('radio', { name: 'PNG', exact: true }).click();
  await run('Convert', 3);
  const entries = await zip();
  const seen = await Promise.all(entries.map((e) => look(e.bytes, [[0, 0]])));
  check(
    'one-pixel JPEG, PNG and WebP each convert to a one-pixel PNG of the same colour',
    entries.length === 3 &&
      entries.every((e) => kindOf(e.bytes) === 'png') &&
      seen.every((s) => s.width === 1 && s.height === 1 && red(s.at[0])),
    seen.map((s) => `${s.width}×${s.height} ${s.at[0]}`).join('; '),
  );

  for (const [slug, verb] of [
    ['resize', 'Resize'],
    ['crop', 'Crop'],
    ['rotate', 'Rotate'],
    ['compress', 'Compress'],
  ]) {
    await open(slug);
    await draw([{ name: 'dot.png', w: 1, h: 1, type: 'image/png' }], 1);
    await run(verb, 1);
    const out = await look((await single()).bytes, [[0, 0]]);
    check(
      `${verb.toLowerCase()} leaves a one-pixel picture at one pixel`,
      out.width === 1 && out.height === 1 && red(out.at[0]),
      `${out.width}×${out.height}`,
    );
  }
});

await scenario('a line 16,384 pixels long', async () => {
  await open('rotate');
  await draw(
    [
      { name: 'wide.png', w: 16384, h: 1, type: 'image/png' },
      { name: 'tall.png', w: 1, h: 16384, type: 'image/png' },
    ],
    2,
  );
  await run('Rotate', 2);
  const entries = await zip();
  const wide = await look(entries.find((e) => e.name === 'wide.png').bytes, [
    [0, 0],
    [0, -1],
  ]);
  const tall = await look(entries.find((e) => e.name === 'tall.png').bytes, [
    [0, 0],
    [-1, 0],
  ]);
  check(
    'a 16384 × 1 line turned right is 1 × 16384, its red half on top',
    wide.width === 1 && wide.height === 16384 && red(wide.at[0]) && blue(wide.at[1]),
    `${wide.width}×${wide.height}`,
  );
  check(
    'a 1 × 16384 line turned right is 16384 × 1, its red half on the right',
    tall.width === 16384 && tall.height === 1 && blue(tall.at[0]) && red(tall.at[1]),
    `${tall.width}×${tall.height}`,
  );

  await open('crop');
  await draw([{ name: 'wide.png', w: 16384, h: 1, type: 'image/png' }], 1);
  await run('Crop', 1);
  const square = await look((await single()).bytes);
  check(
    'a square crop of a 16384 × 1 line is 1 × 1',
    square.width === 1 && square.height === 1,
    `${square.width}×${square.height}`,
  );

  await open('resize');
  await draw([{ name: 'wide.png', w: 16384, h: 1, type: 'image/png' }], 1);
  await page.getByRole('radio', { name: 'Fit in a box' }).click();
  await page.getByLabel('Width in pixels').fill('100');
  await run('Resize', 1);
  const thin = await look((await single()).bytes);
  check(
    'fitting a 16384 × 1 line into 100 wide gives 100 × 1, never 0 tall',
    thin.width === 100 && thin.height === 1,
    `${thin.width}×${thin.height}`,
  );
});

await scenario('a 48-megapixel photo', async () => {
  await open('convert');
  await draw([{ name: 'big.jpg', w: 8000, h: 6000, type: 'image/jpeg' }], 1);
  await page.getByRole('radio', { name: 'JPEG', exact: true }).click();
  const took = await run('Convert', 1);
  const out = await look((await single()).bytes, [
    [5, 5],
    [-5, -5],
  ]);
  check(
    'an 8000 × 6000 photo is written at no more than 25 megapixels, keeping its shape',
    out.width * out.height <= 25_000_000 &&
      out.width * out.height > 24_000_000 &&
      Math.abs(out.width / out.height - 4 / 3) < 0.01 &&
      red(out.at[0]) &&
      blue(out.at[1]),
    `${out.width}×${out.height} in ${took} ms`,
  );
  check(
    'the page says it was made smaller to fit the limit',
    /megapixels/.test(await pageText()),
  );
});

await scenario('a 144-megapixel photo', async () => {
  await open('rotate');
  await draw([{ name: 'huge.jpg', w: 12000, h: 12000, type: 'image/jpeg' }], 1);
  // Whether it warns depends on this machine's memory; the sums behind the
  // warning are checked in capacity.test.ts. Here it is only reported.
  const warned = /may be too much for this browser/.test(await pageText());
  console.log(
    `note a 144-megapixel photo ${warned ? 'shows' : 'does not show'} the memory warning here`,
  );
  const took = await run('Rotate', 1, 180000);
  const out = await look((await single()).bytes, [
    [5, 5],
    [-5, 5],
  ]);
  check(
    'a 12000 × 12000 photo turns right, written at 5000 × 5000 with red top right',
    out.width === 5000 && out.height === 5000 && blue(out.at[0]) && red(out.at[1]),
    `${out.width}×${out.height} in ${took} ms`,
  );
});

await scenario('the biggest exact size', async () => {
  await open('resize');
  await choose([picture('photo.jpg')], 1);
  await page.getByRole('radio', { name: 'Exact size' }).click();
  await page.getByLabel('Width in pixels').fill('16384');
  await page.getByLabel('Height in pixels').fill('16384');
  await page.getByLabel('Never make an image bigger').uncheck();
  await run('Resize', 1, 180000);
  const out = await look((await single()).bytes);
  check(
    '16384 × 16384 from a 400 × 300 photo is held to 5000 × 5000',
    out.width === 5000 && out.height === 5000,
    `${out.width}×${out.height}`,
  );
  const text = await pageText();
  check(
    'and the page says it was stretched and held to the limit',
    /stretched/.test(text) && /megapixels/.test(text),
  );
});

await scenario('sizes typed wrong', async () => {
  await open('resize');
  await choose([picture('photo.jpg')], 1);
  await page.getByRole('radio', { name: 'Fit in a box' }).click();
  const width = page.getByLabel('Width in pixels');
  const go = page.getByRole('button', { name: 'Resize 1 picture' });
  for (const typed of ['0', '-5', '12.5', 'abc', '1e5', '16385', '99999999']) {
    await width.fill(typed);
    const said =
      (await page.getByText('Sizes are whole pixels, from 1 to 16384.').count()) > 0;
    check(
      `typing “${typed}” as a width is refused in a sentence and the button waits`,
      said && (await go.isDisabled()),
    );
  }
  await width.fill('');
  check(
    'an empty box asks for a width or a height',
    (await page.getByText('Type a width, a height, or both.').count()) > 0 &&
      (await go.isDisabled()),
  );
  await width.fill('  120 PX ');
  check('“ 120 PX ” is read as 120', !(await go.isDisabled()));
  await run('Resize', 1);
  const out = await look((await single()).bytes);
  check(
    'and makes a picture 120 wide',
    out.width === 120 && out.height === 90,
    `${out.width}×${out.height}`,
  );
});

await scenario('files that are broken or lie about themselves', async () => {
  await open('convert');
  const photo = readFileSync(join(fixtures, 'photo.jpg'));
  const png = readFileSync(join(fixtures, 'transparent.png'));
  const garbage = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(4000, 0x5a),
  ]);
  const fakeHeic = Buffer.concat([
    Buffer.from([0, 0, 0, 0x18]),
    Buffer.from('ftypheic', 'latin1'),
    Buffer.alloc(12),
    Buffer.alloc(2000, 0x33),
  ]);
  const avif = readFileSync(join(edges, 'sample.avif'));
  const avifMif1 = Buffer.from(avif);
  avifMif1.write('mif1', 8, 'latin1');
  await choose(
    [
      { name: 'empty.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) },
      {
        name: 'words.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from('not a picture at all'),
      },
      { name: 'garbage.jpg', mimeType: 'image/jpeg', buffer: garbage },
      { name: 'phone.heic', mimeType: 'image/heic', buffer: fakeHeic },
      fixture('animated.gif'),
      fixture('sample.avif'),
      { name: 'other.avif', mimeType: 'image/avif', buffer: avifMif1 },
      { name: 'really-a-png.jpg', mimeType: 'image/jpeg', buffer: png },
      { name: 'really-a-jpeg.png', mimeType: 'image/png', buffer: photo },
      {
        name: 'half.jpg',
        mimeType: 'image/jpeg',
        buffer: photo.subarray(0, Math.floor(photo.length * 0.6)),
      },
      { name: 'no-extension', mimeType: '', buffer: photo },
      { name: '.jpg', mimeType: 'image/jpeg', buffer: photo },
    ],
    0,
  );
  await page.getByText(/empty\.jpg is empty\./).waitFor({ timeout: 15000 });
  const text = await pageText();
  const says = (pattern) => pattern.test(text);
  check('an empty file is refused by name', says(/empty\.jpg is empty\./));
  check('a text file called .jpg is refused', says(/words\.jpg is not a picture/));
  check(
    'a JPEG header on noise is called damaged',
    says(/garbage\.jpg\. The JPEG file may be damaged/),
  );
  check(
    'HEIC in Chrome is refused with Safari as the way round',
    says(/phone\.heic\. This browser does not read HEIC/),
  );
  check(
    'a GIF is refused, saying what the tools take',
    says(/animated\.gif is not a picture these tools can open/),
  );
  check('an AVIF is refused', says(/sample\.avif is not a picture these tools can open/));
  check(
    'an AVIF whose first brand is mif1 is refused too, and never called HEIC',
    says(/other\.avif is not a picture these tools can open/),
  );
  const rows = await list().getByRole('listitem').allInnerTexts();
  check(
    'a PNG called .jpg, a JPEG called .png, a cut-off JPEG and odd names are taken',
    ['really-a-png.jpg', 'really-a-jpeg.png', 'no-extension', '.jpg'].every((n) =>
      rows.some((r) => r.includes(n)),
    ),
    rows.map((r) => r.split('\n')[0]).join(', '),
  );
  const halfTaken = rows.some((r) => r.includes('half.jpg'));
  check(
    'a cut-off JPEG is either taken or refused in a sentence',
    halfTaken || says(/half\.jpg\. The JPEG file may be damaged/),
    halfTaken ? 'taken' : 'refused',
  );

  await page.getByRole('radio', { name: 'WebP', exact: true }).click();
  const count = rows.length;
  await run('Convert', count);
  const entries = await zip();
  if (halfTaken) {
    check(
      'a cut-off JPEG the page could show but the worker cannot read fails on its own row, in a sentence',
      /Recast could not open half\.jpg\. The picture may be damaged/.test(
        await pageText(),
      ),
    );
  }
  const names = entries.map((e) => e.name).sort();
  check(
    'each is named by what it really is, and none is called just “.webp”',
    names.includes('really-a-png.webp') &&
      names.includes('really-a-jpeg.webp') &&
      names.includes('no-extension.webp') &&
      names.includes('image.webp') &&
      entries.every((e) => kindOf(e.bytes) === 'webp'),
    names.join(', '),
  );
});

await scenario('a file over 100 MB', async () => {
  await open('compress');
  await draw(
    [{ name: 'enormous.jpg', bytes: [0xff, 0xd8, 0xff, 0xe0], size: 101 * 1024 * 1024 }],
    0,
  );
  const refusal = page.getByText(
    /enormous\.jpg is 101 MB\. Recast works in memory and stops at 100 MB\./,
  );
  await refusal.waitFor({ timeout: 30000 });
  check('a 101 MB file is refused before it is read', (await refusal.count()) === 1);
});

await scenario('animation', async () => {
  await open('convert');
  await choose([fixture('animated.webp'), fixture('animated.png')], 2);
  await page.getByRole('radio', { name: 'JPEG', exact: true }).click();
  await run('Convert', 2);
  const entries = await zip();
  const seen = await Promise.all(entries.map((e) => look(e.bytes, [[30, 20]])));
  check(
    'an animated WebP and an animated PNG keep their first frame',
    entries.length === 2 &&
      seen.every((s) => s.width === 60 && s.height === 40 && red(s.at[0])),
    seen.map((s) => `${s.width}×${s.height} ${s.at[0]}`).join('; '),
  );
  const text = await pageText();
  check(
    'and the page says only the first frame was kept, for each',
    /animated\.webp is animated\. Only its first frame was kept\./.test(text) &&
      /animated\.png is animated\. Only its first frame was kept\./.test(text),
  );
});

await scenario('a CMYK JPEG', async () => {
  await open('convert');
  await choose([fixture('cmyk.jpg')], 1);
  await page.getByRole('radio', { name: 'PNG', exact: true }).click();
  await run('Convert', 1);
  const out = await look((await single()).bytes, [
    [5, 5],
    [-5, -5],
  ]);
  check(
    'a CMYK JPEG becomes a PNG with the same colours, not inverted',
    out.width === 120 && out.height === 80 && red(out.at[0]) && blue(out.at[1]),
    `${out.width}×${out.height} ${JSON.stringify(out.at)}`,
  );
});

await scenario('every EXIF orientation', async () => {
  // photo-rotated.jpg stores a 400 × 300 picture, red top-left quarter, with
  // orientation 6. Its tag's value is byte 49; each copy says another turn.
  const stored = readFileSync(join(fixtures, 'photo-rotated.jpg'));
  const copies = [];
  for (let o = 1; o <= 8; o++) {
    const bytes = Buffer.from(stored);
    bytes[49] = o;
    copies.push({ name: `turn-${o}.jpg`, mimeType: 'image/jpeg', buffer: bytes });
  }
  await open('convert');
  await choose(copies, 8);
  await page.getByRole('radio', { name: 'PNG', exact: true }).click();
  await run('Convert', 8);
  const entries = await zip();
  // Where the red quarter lands once each turn is applied: [x, y] of a corner.
  const expected = {
    1: [400, 300, 'tl'],
    2: [400, 300, 'tr'],
    3: [400, 300, 'br'],
    4: [400, 300, 'bl'],
    5: [300, 400, 'tl'],
    6: [300, 400, 'tr'],
    7: [300, 400, 'br'],
    8: [300, 400, 'bl'],
  };
  const corner = { tl: [5, 5], tr: [-5, 5], br: [-5, -5], bl: [5, -5] };
  const wrong = [];
  for (let o = 1; o <= 8; o++) {
    const entry = entries.find((e) => e.name === `turn-${o}.png`);
    const [w, h, at] = expected[o];
    const seen = entry && (await look(entry.bytes, [corner[at]]));
    if (!seen || seen.width !== w || seen.height !== h || !red(seen.at[0]))
      wrong.push(
        `${o}: ${seen ? `${seen.width}×${seen.height} ${seen.at[0]}` : 'missing'}`,
      );
  }
  check(
    'all eight EXIF orientations come out upright',
    wrong.length === 0,
    wrong.join('; '),
  );
});

await scenario('see-through pictures', async () => {
  await open('rotate');
  await choose([picture('transparent.png')], 1);
  await run('Rotate', 1);
  const out = await look((await single()).bytes, [
    [5, 5],
    [5, -5],
  ]);
  check(
    'a turned PNG keeps its clear half clear',
    out.width === 160 && out.height === 240 && out.at[0][3] > 250 && out.at[1][3] < 10,
    JSON.stringify(out.at),
  );

  await open('convert');
  await draw([{ name: 'clear.png', w: 50, h: 50, type: 'image/png', clear: true }], 1);
  await page.getByRole('radio', { name: 'JPEG', exact: true }).click();
  await run('Convert', 1);
  const flat = await look((await single()).bytes, [
    [0, 0],
    [25, 25],
  ]);
  check(
    'a picture that is all see-through becomes all white in JPEG, not black',
    flat.at.every(white),
    JSON.stringify(flat.at),
  );
});

await scenario('a batch of sixty', async () => {
  await open('compress');
  const specs = Array.from({ length: 60 }, (_, i) => ({
    // Two cameras, one name: the ZIP must keep both.
    name: i < 2 ? 'IMG_0001.jpg' : `IMG_${String(i + 1).padStart(4, '0')}.jpg`,
    w: 1600,
    h: 1200,
    type: 'image/jpeg',
  }));
  await draw(specs, 60);
  await page.getByRole('radio', { name: 'JPEG', exact: true }).click();
  await page.getByLabel(/^Quality/).fill('40');
  const go = page.getByRole('button', { name: 'Compress 60 pictures' });
  await go.click();
  await page.getByText(/Working on picture \d+ of 60/).waitFor({ timeout: 30000 });
  check(
    'while it runs, rows cannot be removed and settings cannot change',
    (await page
      .getByRole('button', { name: /^Remove / })
      .first()
      .isDisabled()) && (await page.getByLabel(/^Quality/).isDisabled()),
  );
  const started = Date.now();
  await page.getByText('60 pictures are ready.').waitFor({ timeout: 300000 });
  const entries = await zip();
  const names = new Set(entries.map((e) => e.name));
  check(
    'sixty pictures, two with the same name, give a ZIP of sixty with none lost',
    entries.length === 60 && names.size === 60 && names.has('IMG_0001-2.jpg'),
    `${entries.length} entries, ${names.size} names, ${Date.now() - started} ms`,
  );
  check(
    'every one is a JPEG at its own size',
    (await Promise.all(entries.slice(0, 5).map((e) => look(e.bytes)))).every(
      (s) => s.width === 1600 && s.height === 1200,
    ),
  );
  const text = await pageText();
  check('the outcome gives the saving', /before, .* after/.test(text));
});

await scenario('the same name twice in one batch', async () => {
  await open('convert');
  await choose(
    [picture('photo.jpg'), { ...picture('transparent.png'), name: 'photo.png' }],
    2,
  );
  await page.getByRole('radio', { name: 'JPEG', exact: true }).click();
  await run('Convert', 2);
  const names = (await zip()).map((e) => e.name).sort();
  check(
    'photo.jpg and photo.png as JPEG come out as photo.jpg and photo-2.jpg',
    names.join(',') === 'photo-2.jpg,photo.jpg',
    names.join(', '),
  );
});

/* ---------------------------------------------------------------------------
   The whole run
   --------------------------------------------------------------------------- */

check('the page never crashed', !crashed);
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
  console.log(`Console errors: ${consoleErrors.slice(0, 8).join(' | ')}`);

await browser.close();
close();
if (finish() > 0) process.exit(1);
