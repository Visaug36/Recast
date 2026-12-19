/**
 * The v4 options board, opened in Chromium with no network: it draws every
 * mockup, its embedded fonts load, the pick-lists redraw "Your combination",
 * and nothing is fetched. Screenshots of each direction are saved for review.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { checker, serve } from './static-server.mjs';

const shots = join(process.env.SCRATCH ?? '/tmp', 'recast-design-shots');
mkdirSync(shots, { recursive: true });
const { origin, base, close } = await serve(4193);
const { check, finish } = checker();
const browser = await chromium.launch();
const errors = [];
const fetched = [];
for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 900 },
    colorScheme: scheme,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    const url = r.url();
    if (!url.startsWith('data:') && !url.endsWith('/design/v4-options.html'))
      fetched.push(url);
  });
  await page.goto(`${base}/design/v4-options.html`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  if (scheme === 'light') {
    const frames = await page.locator('#directions-list .frame').count();
    check(
      'five directions, three screens each, four frames a screen',
      frames === 60,
      `${frames}`,
    );
    const families = [
      'Schibsted Grotesk',
      'Spline Sans Mono',
      'Fraunces',
      'Source Sans 3',
      'Instrument Sans',
      'JetBrains Mono',
      'Hanken Grotesk',
      'Geist',
      'Geist Mono',
      'IBM Plex Mono',
    ];
    const loaded = await page.evaluate(
      (list) => list.filter((f) => document.fonts.check(`16px '${f}'`)),
      families,
    );
    check(
      'every embedded font loads',
      loaded.length === families.length,
      loaded.join(', '),
    );
    await page.locator('label.opt', { hasText: 'Mulberry' }).click();
    check(
      'a palette pick redraws the summary',
      (await page.locator('#summary').innerText()).includes('Mulberry'),
    );
    await page.locator('label.opt', { hasText: 'C · Lilac calm' }).click();
    check(
      'a direction pick resets the lists to its own settings',
      (await page.locator('#summary').innerText()).includes('Amethyst'),
    );
    check(
      'the board fits a phone screen',
      await page
        .setViewportSize({ width: 390, height: 844 })
        .then(() =>
          page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ),
    );
    await page.setViewportSize({ width: 1360, height: 900 });
  }
  for (const id of ['folio', 'console', 'calm', 'workshop', 'signal']) {
    await page
      .locator(`#dir-${id}`)
      .screenshot({ path: join(shots, `${scheme}-${id}.png`) });
  }
  await page.locator('#mix').scrollIntoViewIfNeeded();
  await page.locator('#picks').screenshot({ path: join(shots, `${scheme}-picks.png`) });
  await context.close();
}
check('nothing was fetched', fetched.length === 0, fetched.slice(0, 3).join(', '));
check('no script errors', errors.length === 0, errors.slice(0, 3).join(' | '));
void origin;
await browser.close();
await close();
process.exit(finish() > 0 ? 1 : 0);
