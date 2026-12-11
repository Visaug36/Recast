/**
 * The image tools in a real browser, with the network watched throughout.
 *
 * The unit tests check the sums; this drives the five screens a person uses.
 * Real pictures go in (a JPEG, a PNG with see-through areas, a WebP and a
 * phone photo whose camera recorded it sideways), each tool runs in the
 * worker, and every download is opened again in the browser and measured:
 * its kind from its first bytes, its size in pixels, and the colour at known
 * places, so a turn the wrong way or a crop off-centre fails here.
 *
 * Every request, the worker's included, is recorded. The check fails if any
 * of them leaves this origin, is anything but a read (GET or HEAD), or
 * carries a body. Photos are the most personal files Recast handles, so "they
 * stay in the tab" is asserted rather than promised.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright';
import { checker, root, serve, watchNetwork } from './static-server.mjs';

const fixtures = join(root, 'test', 'fixtures');
const downloads = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-image-tools');
mkdirSync(downloads, { recursive: true });

const JPG = join(fixtures, 'photo.jpg'); // 400 × 300, red top-left quarter, blue elsewhere
const SIDEWAYS = join(fixtures, 'photo-rotated.jpg'); // the same, stored with EXIF turn 6
const PNG = join(fixtures, 'transparent.png'); // 240 × 160, green left half, clear right half
const WEBP = join(fixtures, 'sample.webp'); // 300 × 200, one plum colour

const { origin, base, missing, close } = await serve(4180);
const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(
  existsSync(preinstalled) ? { executablePath: preinstalled } : {},
);
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const net = watchNetwork(page, origin);
const { check, finish } = checker();

// The worker's requests, counted at the context so none can be missed.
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
page.on('worker', (worker) =>
  check(
    'the image worker starts from this site',
    worker.url().startsWith(origin),
    worker.url(),
  ),
);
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

/** What a file's first bytes say it is. */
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

/** Opens a picture in the page and reads its size and the colours at some points. */
async function look(bytes, points) {
  return page.evaluate(
    async ({ b64, points }) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data]));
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

const red = ([r, g, b]) => r > 180 && g < 110 && b < 90;
const blue = ([r, , b]) => r < 90 && b > 120;
const green = ([r, g, b]) => g > 80 && r < 80 && b < 110;
const white = ([r, g, b]) => r > 235 && g > 235 && b > 235;

async function open(slug, files) {
  await page.goto(`${base}/w/images/${slug}/`);
  await page.getByRole('button', { name: 'Choose pictures' }).waitFor();
  await page.setInputFiles('input[type=file]', files);
  await page
    .getByRole('list', { name: 'Pictures in this batch' })
    .getByRole('listitem')
    .nth(files.length - 1)
    .waitFor({ timeout: 10000 });
}

async function run(verb, count) {
  await page
    .getByRole('button', { name: `${verb} ${count} picture${count === 1 ? '' : 's'}` })
    .click();
  await page
    .getByText(count === 1 ? / is ready\.$/ : `${count} pictures are ready.`)
    .waitFor({ timeout: 60000 });
}

async function single() {
  return downloadFrom(page.getByRole('button', { name: 'Download', exact: true }));
}

async function zip(expectedName) {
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
  check(`the ZIP is called ${expectedName}`, file.name === expectedName, file.name);
  return entries;
}

try {
  // 1. Convert: three kinds to JPEG, then to WebP.
  await open('convert', [JPG, PNG, WEBP]);
  await run('Convert', 3);
  let entries = await zip('recast-convert.zip');
  check(
    'three pictures became three JPEGs',
    entries.length === 3 && entries.every((e) => kindOf(e.bytes) === 'jpg'),
    entries.map((e) => `${e.name} ${kindOf(e.bytes)}`).join(', '),
  );
  const flat = entries.find((e) => e.name === 'transparent.jpg');
  const flatLook =
    flat &&
    (await look(flat.bytes, [
      [10, 10],
      [-10, 10],
    ]));
  check(
    'a PNG’s see-through half turns white in JPEG, and its colour stays',
    !!flatLook && green(flatLook.at[0]) && white(flatLook.at[1]),
    JSON.stringify(flatLook?.at),
  );
  check(
    'the page says the see-through areas were filled',
    (await page.getByText(/see-through/).count()) > 0,
  );
  check(
    'a JPEG asked to be a JPEG is kept as it was',
    entries.find((e) => e.name === 'photo.jpg')?.bytes.equals(readFileSync(JPG)) === true,
  );

  await page.getByRole('radio', { name: 'WebP', exact: true }).click();
  await run('Convert', 3);
  entries = await zip('recast-convert.zip');
  check(
    'the same three became WebP',
    entries.length === 3 && entries.every((e) => kindOf(e.bytes) === 'webp'),
    entries.map((e) => e.name).join(', '),
  );
  const keptAlpha = entries.find((e) => e.name === 'transparent.webp');
  const alphaLook = keptAlpha && (await look(keptAlpha.bytes, [[-10, 10]]));
  check(
    'WebP keeps the see-through half see-through',
    !!alphaLook && alphaLook.at[0][3] < 10,
    JSON.stringify(alphaLook?.at),
  );

  // 2. Resize: half, then into a box.
  await open('resize', [JPG]);
  await run('Resize', 1);
  let file = await single();
  let seen = await look(file.bytes, [
    [5, 5],
    [-5, -5],
  ]);
  check(
    'resize at 50% makes 400 × 300 into 200 × 150, the right way round',
    seen.width === 200 && seen.height === 150 && red(seen.at[0]) && blue(seen.at[1]),
    `${seen.width} × ${seen.height}`,
  );
  check(
    'it stays a JPEG with its own name',
    kindOf(file.bytes) === 'jpg' && file.name === 'photo.jpg',
  );
  await page.getByRole('radio', { name: 'Fit in a box' }).click();
  await page.getByLabel('Width in pixels').fill('100');
  await run('Resize', 1);
  seen = await look((await single()).bytes, []);
  check(
    'fitting a width of 100 keeps the shape',
    seen.width === 100 && seen.height === 75,
    `${seen.width} × ${seen.height}`,
  );
  await page.getByLabel('Width in pixels').fill('1000');
  await run('Resize', 1);
  check(
    'a box bigger than the picture leaves it as it is, and says why',
    (await page.getByText(/Never make an image bigger/).count()) > 1,
  );

  // 3. Compress: lower quality, smaller file.
  await open('compress', [JPG, PNG]);
  await page.getByRole('radio', { name: 'JPEG', exact: true }).click();
  await page.getByLabel(/^Quality/).fill('30');
  await run('Compress', 2);
  const outcome = await page.getByText(/ before, .* after/).textContent();
  entries = await zip('recast-compress.zip');
  const before = readFileSync(JPG).length + readFileSync(PNG).length;
  const after = entries.reduce((sum, e) => sum + e.bytes.length, 0);
  check(
    'compressing to JPEG at 30 makes the batch smaller',
    after < before && entries.every((e) => kindOf(e.bytes) === 'jpg'),
    `${before} → ${after} bytes; page says “${outcome}”`,
  );

  // 4. Crop: a square from the middle of each.
  await open('crop', [JPG]);
  await run('Crop', 1);
  seen = await look((await single()).bytes, [
    [5, 5],
    [-5, 5],
  ]);
  check(
    'a square crop of 400 × 300 is 300 × 300 from the middle',
    seen.width === 300 && seen.height === 300 && red(seen.at[0]) && blue(seen.at[1]),
    `${seen.width} × ${seen.height}, ${JSON.stringify(seen.at)}`,
  );
  await page.getByRole('button', { name: 'Adjust the crop of photo.jpg' }).click();
  const box = page.getByRole('group', { name: /Crop of photo\.jpg/ });
  await box.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Done' }).click();
  await run('Crop', 1);
  // The red quarter spans x 0 to 199. Centred, the crop starts at x 50, so its
  // x 105 is red; at the right edge it starts at x 100, so its x 105 is blue.
  seen = await look((await single()).bytes, [[105, 5]]);
  check(
    'moving the crop to the right edge with the keyboard moves what it keeps',
    seen.width === 300 && blue(seen.at[0]),
    JSON.stringify(seen.at),
  );

  // 5. Rotate: a quarter turn right, and a photo the camera stored sideways.
  await open('rotate', [JPG, SIDEWAYS]);
  await run('Rotate', 2);
  entries = await zip('recast-rotate.zip');
  const turned = await look(entries.find((e) => e.name === 'photo.jpg').bytes, [
    [5, 5],
    [-5, 5],
  ]);
  check(
    'a right turn puts the red corner top right',
    turned.width === 300 &&
      turned.height === 400 &&
      blue(turned.at[0]) &&
      red(turned.at[1]),
    `${turned.width} × ${turned.height}`,
  );
  const upright = await look(entries.find((e) => e.name === 'photo-rotated.jpg').bytes, [
    [-5, -5],
    [5, 5],
  ]);
  check(
    'a sideways photo is read upright first, then turned',
    upright.width === 400 &&
      upright.height === 300 &&
      red(upright.at[0]) &&
      blue(upright.at[1]),
    `${upright.width} × ${upright.height}`,
  );

  // 6. A file that is not a picture is refused before anything runs.
  await page.goto(`${base}/w/images/convert/`);
  await page.setInputFiles('input[type=file]', [
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('plain words') },
  ]);
  const refusal = page.getByText(/notes\.txt is not a picture/);
  await refusal.waitFor({ timeout: 10000 }).catch(() => {});
  check('a text file is refused with a reason', (await refusal.count()) === 1);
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
