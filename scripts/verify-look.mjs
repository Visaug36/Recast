/**
 * The v4 look, checked in a real browser: the main screens in light and dark,
 * on a laptop and a phone. Each screen must show its heading, fit the width
 * with no sideways scroll, throw no script error and fetch nothing from another
 * server. Screenshots go to $SCRATCH/recast-look-shots, and with DUMP_SHOTS=1
 * they are also written into the log as small JPEGs, for a reviewer whose
 * machine cannot download a run's files.
 *
 * Run after `pnpm build`: `pnpm verify:look`.
 */
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { checker, serve, watchNetwork } from './static-server.mjs';

const { origin, base, close } = await serve(4193);
const { check, finish } = checker();
const shots = join(process.env.SCRATCH ?? tmpdir(), 'recast-look-shots');
mkdirSync(shots, { recursive: true });

/** The screens the README shows, taken at the size of the window. */
const README = new Set([
  'home-light-laptop',
  'home-dark-laptop',
  'home-light-phone',
  'workspace-pdf-light-laptop',
  'qr-make-dark-laptop',
  'pdf-annotate-dark-phone',
]);
const readme = join(shots, 'readme');
mkdirSync(readme, { recursive: true });

const SCREENS = [
  ['home', '/'],
  ['workspace-pdf', '/w/pdf/'],
  ['workspace-word', '/w/word/'],
  ['workspace-images', '/w/images/'],
  ['qr-make', '/w/qr/make/'],
  ['pdf-annotate', '/w/pdf/annotate/'],
  ['media-trim', '/w/media/trim/'],
  ['text-count', '/w/text/count/'],
  ['matrix', '/matrix/'],
];
const SIZES = {
  laptop: { viewport: { width: 1280, height: 800 } },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
};

/** The home page at the edges of the laptop layout, where the hero is most
 *  likely to look unbalanced: just past the breakpoint, and very wide. */
const EDGES = {
  medium: { viewport: { width: 1024, height: 768 } },
  wide: { viewport: { width: 1920, height: 1080 } },
};

const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  for (const [size, options] of Object.entries(EDGES)) {
    const context = await browser.newContext({
      ...options,
      colorScheme: scheme,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(
      `home ${scheme} ${size}: fits the width`,
      overflow <= 1,
      `${overflow}px too wide`,
    );
    await page.screenshot({ path: join(shots, `home-${scheme}-${size}.png`) });
    await context.close();
  }
}
for (const scheme of ['light', 'dark']) {
  for (const [size, options] of Object.entries(SIZES)) {
    const context = await browser.newContext({
      ...options,
      colorScheme: scheme,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const seen = watchNetwork(page, origin);
    for (const [name, path] of SCREENS) {
      await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
      const label = `${name} ${scheme} ${size}`;
      const heading = await page
        .locator('h1')
        .first()
        .isVisible()
        .catch(() => false);
      check(`${label}: has its heading`, heading);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      check(`${label}: fits the width`, overflow <= 1, `${overflow}px too wide`);
      if (README.has(`${name}-${scheme}-${size}`))
        await page.screenshot({ path: join(readme, `${name}-${scheme}-${size}.png`) });
      await page.screenshot({
        path: join(shots, `${name}-${scheme}-${size}.png`),
        fullPage: size === 'phone' || name === 'home',
      });
    }
    check(
      `${scheme} ${size}: no script errors`,
      errors.length === 0,
      errors.slice(0, 3).join(' | '),
    );
    check(
      `${scheme} ${size}: nothing fetched from another server`,
      seen.offOrigin.length === 0,
      seen.offOrigin.slice(0, 3).join(', '),
    );
    await context.close();
  }
}

if (process.env.DUMP_SHOTS) {
  const small = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await small.newPage();
  for (const name of readdirSync(shots)
    .filter((n) => n.endsWith('.png'))
    .sort()) {
    const b64 = readFileSync(join(shots, name)).toString('base64');
    const width = name.includes('phone') ? 390 : 900;
    await page.setContent(
      `<img id="i" src="data:image/png;base64,${b64}" style="width:${width}px">`,
    );
    const jpeg = await page.locator('#i').screenshot({ type: 'jpeg', quality: 62 });
    const text = jpeg.toString('base64');
    for (let i = 0; i < text.length; i += 4000)
      console.log(`SHOT ${name} ${i / 4000} ${text.slice(i, i + 4000)}`);
  }
  await small.close();
}

// The README's screenshots, whole, for a maintainer to copy into docs/.
if (process.env.DUMP_README) {
  for (const name of readdirSync(readme).sort()) {
    const text = readFileSync(join(readme, name)).toString('base64');
    for (let i = 0; i < text.length; i += 4000)
      console.log(`README ${name} ${i / 4000} ${text.slice(i, i + 4000)}`);
  }
}

await browser.close();
await close();
process.exit(finish() === 0 ? 0 : 1);
