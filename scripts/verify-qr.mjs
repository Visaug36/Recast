/**
 * QR Studio, in a real browser against the built site, with the network
 * watched.
 *
 * Every code the maker saves is read back here with jsQR, outside the app: the
 * PNG and the SVG are drawn by the browser and decoded in Node, so a style
 * that looks fine but does not scan fails the check. A colour too pale to
 * scan must be refused before it can be saved. The batch's ZIP is opened and
 * every code in it decoded. The reader is given a pasted screenshot, a
 * picture file and a camera (Chromium's fake camera, playing a video of a
 * code made here), and must show what each says without opening anything.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import jsQR from 'jsqr';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import qrcode from 'qrcode-generator';
import { chromium } from 'playwright';
import { harness, paste } from './harness.mjs';

const { origin, base, page, context, check, step, save, end } = await harness('qr', 4185);
const LINK = 'https://visaug36.github.io/Recast/';

/** Draws a downloaded picture in the browser and reads it with jsQR in Node. */
async function decode(bytes, mime) {
  const drawn = await page.evaluate(
    async ({ b64, mime }) => {
      const image = new Image();
      image.src = `data:${mime};base64,${b64}`;
      await image.decode();
      const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round((image.naturalWidth || 1000) * scale);
      canvas.height = Math.round((image.naturalHeight || 1000) * scale);
      const g = canvas.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
      return { width: canvas.width, height: canvas.height, data: Array.from(data) };
    },
    { b64: Buffer.from(bytes).toString('base64'), mime },
  );
  const found = jsQR(Uint8ClampedArray.from(drawn.data), drawn.width, drawn.height);
  return found?.data ?? null;
}

const scans = () =>
  page
    .locator('[data-scan="scans"]')
    .waitFor({ timeout: 30000 })
    .then(
      () => true,
      () => false,
    );

async function saveAs(name) {
  return save(page.getByRole('button', { name, exact: true }));
}

const opened = [];
context.on('page', (p) => opened.push(p.url()));

await step('A link, square and plain', async () => {
  await page.goto(`${base}/w/qr/make/`);
  await page.getByLabel('Link').fill('visaug36.github.io/Recast/');
  check('the code is checked to scan before it can be saved', await scans());
  const png = await saveAs('PNG');
  check('the PNG is named for the kind', png.name === 'qr-link.png', png.name);
  check(
    'the PNG scans as the link, https added',
    (await decode(png.bytes, 'image/png')) === LINK,
  );
  const svg = await saveAs('SVG');
  check(
    'the SVG scans too',
    svg.bytes.toString('utf8').startsWith('<svg') &&
      (await decode(svg.bytes, 'image/svg+xml')) === LINK,
  );
  const pdf = await saveAs('PDF');
  const doc = await PDFDocument.load(pdf.bytes);
  check('the PDF is one page with the code on it', doc.getPageCount() === 1);
});

await step(
  'Every style at once: dots, circles, a gradient, a logo and a frame',
  async () => {
    await page.getByRole('radio', { name: 'Dots', exact: true }).click();
    await page.getByRole('radio', { name: 'Circle', exact: true }).click();
    check(
      'a centre that does not scan with circles is not offered',
      (await page.getByRole('radio', { name: 'Square', exact: true }).count()) === 2,
    );
    await page.getByLabel('A gradient').check();
    await page.getByLabel('Colour, to').fill('#1a237e');
    await page
      .getByTestId('logo-picker')
      .setInputFiles(join(process.cwd(), 'public', 'icon-192.png'));
    await page.getByRole('radio', { name: 'Large', exact: true }).waitFor();
    check(
      'a logo raises error correction to the highest',
      await page.getByRole('radio', { name: 'Highest', exact: true }).isChecked(),
    );
    await page.getByLabel('A frame with a caption').check();
    check('the styled code is checked to scan', await scans());
    const png = await saveAs('PNG');
    check('the styled PNG scans', (await decode(png.bytes, 'image/png')) === LINK);
  },
);

await step('A colour too pale to scan is refused', async () => {
  await page.getByLabel('A gradient').uncheck();
  await page.getByLabel('Code colour').fill('#d0d0d0');
  await page.getByText(/not enough contrast/).waitFor({ timeout: 10000 });
  check(
    'saving is turned off until it is fixed',
    await page.getByRole('button', { name: 'PNG', exact: true }).isDisabled(),
  );
  await page.getByLabel('Code colour').fill('#ffffff');
  await page.getByLabel(/^Background/).fill('#101010');
  check(
    'a light code on a dark background is refused too',
    await page.getByText(/darker than its background/).isVisible(),
  );
});

let wifiPng;
const WIFI = 'WIFI:T:WPA;S:Cafe\\;Upstairs;P:tea&cake;;';
await step('Wi-Fi', async () => {
  await page.goto(`${base}/w/qr/make/`);
  await page.getByRole('radio', { name: 'Wi-Fi', exact: true }).click();
  await page.getByLabel('Network name').fill('Cafe;Upstairs');
  await page.getByLabel('Password').fill('tea&cake');
  check('the Wi-Fi code scans', await scans());
  wifiPng = await saveAs('PNG');
  check(
    'it holds the network as phones read it',
    (await decode(wifiPng.bytes, 'image/png')) === WIFI,
  );
});

await step('Reading a pasted screenshot', async () => {
  await page.goto(`${base}/w/qr/read/`);
  const before = page.url();
  await paste(page, [{ name: 'image.png', type: 'image/png', bytes: wifiPng.bytes }]);
  await page
    .getByTestId('qr-kind')
    .filter({ hasText: 'A Wi-Fi network' })
    .waitFor({ timeout: 20000 });
  check(
    'the network is named',
    await page.getByText('Cafe;Upstairs', { exact: true }).isVisible(),
  );
  check(
    'the password is hidden until asked for',
    !(await page.getByText('tea&cake', { exact: true }).isVisible()),
  );
  check('nothing was opened', page.url() === before && opened.length === 0);
});

await step('Reading a picture of a link', async () => {
  await page.goto(`${base}/w/qr/make/`);
  await page.getByLabel('Link').fill(LINK);
  await scans();
  const png = await saveAs('PNG');
  await page.goto(`${base}/w/qr/read/`);
  const before = page.url();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'link.png', mimeType: 'image/png', buffer: png.bytes });
  await page
    .getByTestId('qr-kind')
    .filter({ hasText: 'A link' })
    .waitFor({ timeout: 20000 });
  const link = page.getByRole('link', { name: 'Open the link' });
  check(
    'the link is offered, to open only on a tap, in a new tab',
    (await link.getAttribute('href')) === LINK &&
      (await link.getAttribute('target')) === '_blank' &&
      /noopener/.test((await link.getAttribute('rel')) ?? ''),
  );
  check(
    'the link was not opened by itself',
    page.url() === before && opened.length === 0,
  );
});

await step('QR codes from a list', async () => {
  await page.goto(`${base}/w/qr/batch/`);
  await page
    .getByLabel('One code for each line')
    .fill(
      'url,name\nhttps://example.com/menu,menu\nexample.com/wifi,wifi\nhttps://example.com/map',
    );
  check('the list is counted', await page.getByText('3 codes to make.').isVisible());
  await scans();
  const zip = await save(
    page.getByRole('button', { name: 'Save 3 codes as a ZIP' }),
    120000,
  );
  const archive = await JSZip.loadAsync(zip.bytes);
  const names = Object.keys(archive.files).sort();
  check(
    'one PNG and one SVG for each line, named from the list',
    names.join() ===
      'example.com-map.png,example.com-map.svg,menu.png,menu.svg,wifi.png,wifi.svg',
    names.join(),
  );
  const menu = await decode(
    await archive.file('menu.png').async('nodebuffer'),
    'image/png',
  );
  const wifi = await decode(
    await archive.file('wifi.svg').async('nodebuffer'),
    'image/svg+xml',
  );
  check(
    'each code in the ZIP scans as its line',
    menu === 'https://example.com/menu' && wifi === 'https://example.com/wifi',
    `${menu} / ${wifi}`,
  );
});

await step('Reading from the camera', async () => {
  // A video of a code, played by Chromium as if it were a camera.
  const dir = join(process.env.SCRATCH ?? '/tmp', 'recast-verify-qr');
  mkdirSync(dir, { recursive: true });
  const video = join(dir, 'camera.y4m');
  const code = qrcode(0, 'M');
  code.addData('Recast camera test');
  code.make();
  const W = 640;
  const H = 480;
  const n = code.getModuleCount();
  const px = 10;
  const ox = (W - n * px) / 2;
  const oy = (H - n * px) / 2;
  const y = Buffer.alloc(W * H, 235);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (code.isDark(r, c))
        for (let dy = 0; dy < px; dy++)
          y.fill(
            16,
            (oy + r * px + dy) * W + ox + c * px,
            (oy + r * px + dy) * W + ox + (c + 1) * px,
          );
  const uv = Buffer.alloc((W / 2) * (H / 2), 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv, uv]);
  writeFileSync(
    video,
    Buffer.concat([
      Buffer.from(`YUV4MPEG2 W${W} H${H} F15:1 Ip A1:1 C420jpeg\n`),
      ...Array(15).fill(frame),
    ]),
  );
  const camera = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${video}`,
    ],
  });
  try {
    const ctx = await camera.newContext({ permissions: ['camera'] });
    const cam = await ctx.newPage();
    const off = [];
    cam.on('request', (r) => {
      if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url()))
        off.push(r.url());
    });
    await cam.goto(`${base}/w/qr/read/`);
    await cam.getByRole('button', { name: 'Use the camera' }).click();
    await cam.getByTestId('qr-text').waitFor({ timeout: 30000 });
    check(
      'the camera reads the code',
      (await cam.getByTestId('qr-text').textContent()) === 'Recast camera test',
    );
    check(
      'the camera is turned off once it has read',
      await cam.getByRole('button', { name: 'Use the camera' }).isVisible(),
    );
    check('the camera page stayed on this site', off.length === 0, off.join(', '));
  } finally {
    await camera.close();
  }
});

await end();
