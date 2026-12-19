/**
 * Keyboard, focus, names and contrast, on every screen, light and dark.
 *
 * The design asks for WCAG AA, full keyboard use, a visible focus ring and
 * reduced motion. This drives the built site in Chromium and checks each:
 *
 * - every control that can take focus is reached with Tab, and nothing traps it;
 * - each focus stop shows a ring (an outline or a shadow), on screen;
 * - every button, link, field and radio has a name a screen reader can read;
 * - every visible piece of text meets AA contrast against what is behind it
 *   (4.5 to 1, or 3 to 1 for large text), in light and dark;
 * - with reduced motion on, nothing moves or changes size as it transitions.
 *
 * Colours are read through a canvas, so any CSS colour (oklch included) is
 * compared in sRGB, as a screen shows it. Disabled controls are exempt from
 * contrast, as WCAG allows; text over a picture or gradient is skipped and
 * counted, not guessed at.
 */
import { join } from 'node:path';
import { chromium } from 'playwright';
import { formPdf, letterPdf } from './pdf-scene.mjs';
import { drawPage } from './ocr-scene.mjs';
import { drawPhoto } from './scan-scene.mjs';
import { checker, root, serve } from './static-server.mjs';
import { wavFile } from './media-scene.mjs';

const fixtures = join(root, 'test', 'fixtures');
const { base, missing, close } = await serve(4178);
const { check, finish } = checker();

const letter = await letterPdf();
const changed = await letterPdf({ extra: 'One added line.' });
const pdfFile = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });

/** Opens a PDF tool with files, and waits for its own controls. */
const withPdf = (files, ready) => async (page) => {
  await page.locator('input[type=file]').setInputFiles(files);
  await ready(page).waitFor({ timeout: 60000 });
};

/** Each screen, and how to get it into an interesting state. */
const SCREENS = [
  { name: 'home', path: '/' },
  {
    name: 'command palette',
    path: '/',
    async setup(page) {
      await page.keyboard.press('Control+k');
      await page.getByRole('dialog').waitFor({ timeout: 10000 });
      await page.keyboard.type('scan');
    },
    tabbable: false,
  },
  { name: 'Images workspace', path: '/w/images/' },
  { name: 'Word workspace', path: '/w/word/' },
  { name: 'matrix', path: '/matrix/' },
  { name: 'Images to PDF, empty', path: '/w/images/to-pdf/' },
  {
    name: 'Images to PDF, with pages',
    path: '/w/images/to-pdf/',
    async setup(page) {
      await page.setInputFiles('input[type=file]:not([capture])', [
        join(fixtures, 'photo.jpg'),
        join(fixtures, 'sample.webp'),
      ]);
      await page.getByRole('button', { name: /^Page 2,/ }).waitFor({ timeout: 60000 });
    },
  },
  { name: 'Scan to PDF, empty', path: '/w/images/scan/' },
  {
    name: 'Scan to PDF, with a page',
    path: '/w/images/scan/',
    async setup(page) {
      await page.setInputFiles('input[type=file]:not([capture])', [
        {
          name: 'notes.jpg',
          mimeType: 'image/jpeg',
          buffer: await drawPhoto(page, true),
        },
      ]);
      await page
        .getByRole('img', { name: /notes\.jpg, flattened/ })
        .waitFor({ timeout: 60000 });
    },
  },
  { name: 'Read text, empty', path: '/w/images/read-text/' },
  {
    name: 'Read text, with its result',
    path: '/w/images/read-text/',
    async setup(page) {
      await page.setInputFiles('input[type=file]', [
        { name: 'letter.png', mimeType: 'image/png', buffer: await drawPage(page) },
      ]);
      await page.getByRole('button', { name: 'Read the text' }).click();
      await page.getByText(/ is ready\.$/).waitFor({ timeout: 180000 });
    },
  },
  { name: 'Convert images, empty', path: '/w/images/convert/' },
  {
    name: 'Compress images, done',
    path: '/w/images/compress/',
    async setup(page) {
      await page.setInputFiles('input[type=file]', [
        join(fixtures, 'photo.jpg'),
        join(fixtures, 'transparent.png'),
      ]);
      await page.getByRole('button', { name: 'Compress 2 pictures' }).click();
      await page.getByText('2 pictures are ready.').waitFor({ timeout: 60000 });
    },
  },
  {
    name: 'Crop images, adjusting one',
    path: '/w/images/crop/',
    async setup(page) {
      await page.setInputFiles('input[type=file]', [join(fixtures, 'photo.jpg')]);
      await page.getByRole('button', { name: 'Adjust the crop of photo.jpg' }).click();
      await page.getByRole('group', { name: /Crop of photo\.jpg/ }).waitFor();
    },
  },
  { name: 'Rotate images, empty', path: '/w/images/rotate/' },
  { name: 'PDF workspace', path: '/w/pdf/' },
  { name: 'a PDF tool, empty', path: '/w/pdf/organize/' },
  {
    name: 'Organize, with pages',
    path: '/w/pdf/organize/',
    setup: withPdf(pdfFile('statement.pdf', letter), (p) =>
      p.getByRole('button', { name: /^Page 3,/ }).locator('img'),
    ),
  },
  {
    name: 'Redact, with a box',
    path: '/w/pdf/redact/',
    async setup(page) {
      await withPdf(pdfFile('statement.pdf', letter), (p) =>
        p.locator('[data-box-stage] img'),
      )(page);
      await page.getByRole('button', { name: 'Add a black box' }).click();
    },
  },
  {
    name: 'Sign, typed',
    path: '/w/pdf/sign/',
    async setup(page) {
      await withPdf(pdfFile('statement.pdf', letter), (p) =>
        p.locator('[data-box-stage] img'),
      )(page);
      await page.getByRole('radio', { name: 'Type' }).click();
      await page.getByLabel('Your name, as you sign it').fill('Alex Doe');
      await page.getByRole('button', { name: 'Add a signature' }).click();
    },
  },
  {
    name: 'Page numbers and watermark',
    path: '/w/pdf/stamp/',
    async setup(page) {
      await withPdf(pdfFile('statement.pdf', letter), (p) =>
        p.getByRole('button', { name: 'Add to the PDF' }),
      )(page);
      await page.getByRole('radio', { name: 'Text' }).click();
    },
  },
  {
    name: 'Fill a form',
    path: '/w/pdf/fill/',
    setup: withPdf(pdfFile('form.pdf', await formPdf()), (p) =>
      p.getByLabel('Full name'),
    ),
  },
  {
    name: 'Annotate, with a text box',
    path: '/w/pdf/annotate/',
    async setup(page) {
      await withPdf(pdfFile('statement.pdf', letter), (p) =>
        p.locator('[data-words="ready"]'),
      )(page);
      await page.getByRole('radio', { name: 'Text box', exact: true }).click();
      await page.getByTestId('annotate-stage').focus();
      await page.keyboard.press('Enter');
      await page.getByLabel('Text box', { exact: true }).fill('Exam on Thursday');
    },
  },
  {
    name: 'Print layouts, folded sheet',
    path: '/w/pdf/print/',
    async setup(page) {
      await withPdf(pdfFile('statement.pdf', letter), (p) =>
        p.getByRole('radio', { name: 'Folded sheet', exact: true }),
      )(page);
      await page.getByRole('radio', { name: 'Folded sheet', exact: true }).click();
    },
  },
  {
    name: 'QR maker, with a styled link',
    path: '/w/qr/make/',
    async setup(page) {
      await page.getByLabel('Link').fill('example.com');
      await page.getByLabel('A frame with a caption').check();
      await page.locator('[data-scan="scans"]').waitFor({ timeout: 30000 });
    },
  },
  { name: 'QR reader', path: '/w/qr/read/' },
  { name: 'QR Studio workspace', path: '/w/qr/' },
  { name: 'Media workspace', path: '/w/media/' },
  {
    name: 'Video to sound, with a sound file',
    path: '/w/media/audio/',
    async setup(page) {
      await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wavFile(2) });
      await page.getByRole('region', { name: 'Options' }).waitFor({ timeout: 60000 });
    },
  },
  {
    name: 'Trim, with a sound file and a result',
    path: '/w/media/trim/',
    async setup(page) {
      await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wavFile(2) });
      await page.getByLabel('End', { exact: true }).fill('1');
      await page.getByLabel('End', { exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Trim', exact: true }).click();
      await page.getByTestId('media-result').waitFor({ timeout: 60000 });
    },
  },
  { name: 'Make a video smaller', path: '/w/media/compress/' },
  {
    name: 'Word counter, with text',
    path: '/w/text/count/',
    async setup(page) {
      await page.getByLabel('Your text').fill('Counting words. Two sentences here.');
    },
  },
  {
    name: 'Write a document, with a table',
    path: '/w/text/write/',
    async setup(page) {
      await page.getByRole('textbox', { name: 'Document' }).click();
      await page.keyboard.type('A heading');
      await page.getByRole('button', { name: 'Heading 1', exact: true }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Table', exact: true }).click();
    },
  },
  { name: 'Text and Markdown workspace', path: '/w/text/' },
  {
    name: 'Compare, with differences',
    path: '/w/pdf/compare/',
    async setup(page) {
      await withPdf([pdfFile('first.pdf', letter), pdfFile('second.pdf', changed)], (p) =>
        p.getByRole('button', { name: 'Compare the text' }),
      )(page);
      await page.getByRole('button', { name: 'Compare the text' }).click();
      await page.getByText(/only in first\.pdf/).waitFor({ timeout: 60000 });
    },
  },
];

/** Runs in the page: every visible text below AA, against what is behind it. */
function lowContrast() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    g.clearRect(0, 0, 1, 1);
    g.fillStyle = '#000';
    g.fillStyle = css;
    g.fillRect(0, 0, 1, 1);
    const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
    return [r, gr, b, a / 255];
  };
  const over = (top, under) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
  };
  const lum = ([r, gr, b]) => {
    const c = [r, gr, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const page = rgba(getComputedStyle(document.documentElement).backgroundColor);
  const canvasColour =
    page[3] > 0 ? page : rgba(getComputedStyle(document.body).backgroundColor);

  /** The colour behind an element, or undefined over a picture or gradient. */
  const behind = (el) => {
    const layers = [];
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') return undefined;
      if (node.tagName === 'IMG' || node.tagName === 'VIDEO') return undefined;
      const bg = rgba(style.backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] >= 1) break;
    }
    let colour = canvasColour[3] > 0 ? canvasColour : [255, 255, 255, 1];
    for (const layer of layers.reverse()) colour = over(layer, colour);
    return colour;
  };

  const failures = [];
  let skipped = 0;
  let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const el = text.parentElement;
    if (!el || seen.has(el) || !text.textContent.trim()) continue;
    seen.add(el);
    if (el.closest('svg, script, style, [aria-hidden="true"], [hidden]')) continue;
    if (
      el.closest(
        'button:disabled, [aria-disabled="true"], input:disabled, fieldset:disabled',
      )
    )
      continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) continue; // visually hidden
    const style = getComputedStyle(el);
    if (style.visibility !== 'visible' || style.display === 'none') continue;
    let opacity = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement)
      opacity *= Number(getComputedStyle(n).opacity);
    if (opacity === 0) continue;
    const bg = behind(el);
    if (!bg) {
      skipped += 1;
      continue;
    }
    const fg = rgba(style.color);
    const shown = over([fg[0], fg[1], fg[2], fg[3] * opacity], bg);
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const r = ratio(shown, bg);
    checked += 1;
    if (r + 0.005 < need)
      failures.push(
        `"${text.textContent.trim().slice(0, 40)}" ${r.toFixed(2)}:1 (needs ${need})`,
      );
  }
  return { failures, skipped, checked };
}

/** Runs in the page: what can take focus with Tab, by a stable description. */
function tabbable() {
  const sel =
    'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';
  return [...document.querySelectorAll(sel)]
    .filter((el) => {
      if (el.tabIndex < 0 || el.disabled || el.hidden) return false;
      if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
      const style = getComputedStyle(el);
      if (style.visibility !== 'visible' || style.display === 'none') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })
    .map((el, i) => {
      // Tagged, so two controls with the same markup (a header link and the
      // footer's copy of it) are still two stops.
      el.dataset.a11yStop = String(i);
      return `${i} ${el.outerHTML.slice(0, 100)}`;
    });
}

/** Tabs through the page, checking each stop shows a ring. */
async function tabThrough(page, limit = 150) {
  const reached = new Set();
  const noRing = [];
  const offScreen = [];
  let last = '';
  // Start from the top of the document, as a keyboard user arriving does.
  // Blurring is not enough: the browser keeps its place at whatever a setup
  // step last clicked, and Tab would carry on from there. So focus moves to a
  // marker at the very start of the page, which is taken away after the walk.
  await page.evaluate(() => {
    document.activeElement?.blur();
    const start = document.createElement('span');
    start.tabIndex = -1;
    start.dataset.a11yStart = '';
    document.body.prepend(start);
    start.focus();
    window.scrollTo(0, 0);
  });
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return undefined;
      const style = getComputedStyle(el);
      const ring =
        (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== 'none';
      const r = el.getBoundingClientRect();
      const visible =
        r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
      return {
        id: `${el.dataset.a11yStop ?? 'untagged'} ${el.outerHTML.slice(0, 100)}`,
        label: (el.getAttribute('aria-label') || el.textContent || el.tagName)
          .trim()
          .slice(0, 40),
        ring,
        visible,
      };
    });
    if (!stop) break;
    // A player's own buttons sit inside it, so its play button, timeline and
    // volume are several stops on one element, one after the other. Only a
    // return to an earlier control means the walk has gone all the way round.
    if (stop.id === last) continue;
    if (reached.has(stop.id)) break; // wrapped round
    last = stop.id;
    reached.add(stop.id);
    if (!stop.ring) noRing.push(stop.label);
    if (!stop.visible) offScreen.push(stop.label);
  }
  await page.evaluate(() => document.querySelector('[data-a11y-start]')?.remove());
  return { reached, noRing, offScreen };
}

/**
 * Waits for colour and opacity transitions to finish. A setup step's last click
 * can start a 250 ms fade (a button turning on, a radio turning plum), and the
 * screen is measured as people see it once that fade has ended, not part way.
 */
async function settle(page) {
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => undefined)),
    );
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

/** Accessible names, from the accessibility tree Playwright builds. */
async function unnamed(page) {
  const tree = await page.locator('body').ariaSnapshot();
  return tree
    .split('\n')
    .map((line) => line.trim())
    .filter((line) =>
      /^- (button|link|radio|checkbox|textbox|combobox|slider|switch|tab|menuitem|option)(:| \[|$)/.test(
        line,
      ),
    );
}

const browser = await chromium.launch();

for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: scheme,
  });
  const page = await context.newPage();
  for (const screen of SCREENS) {
    const tag = `${screen.name}, ${scheme}`;
    try {
      await page.goto(`${base}${screen.path}`, { waitUntil: 'networkidle' });
      if (screen.setup) await screen.setup(page);
      await settle(page);

      const contrast = await page.evaluate(lowContrast);
      check(
        `${tag}: text meets AA contrast`,
        contrast.failures.length === 0,
        contrast.failures.length
          ? contrast.failures.slice(0, 4).join('; ')
          : `${contrast.checked} checked, ${contrast.skipped} over a picture`,
      );

      if (scheme === 'light') {
        const nameless = await unnamed(page);
        check(
          `${tag}: every control has a name`,
          nameless.length === 0,
          nameless.slice(0, 4).join('; '),
        );

        if (screen.tabbable !== false) {
          const all = await page.evaluate(tabbable);
          const { reached, noRing, offScreen } = await tabThrough(page, all.length + 20);
          const missed = all.filter((id) => !reached.has(id));
          check(
            `${tag}: Tab reaches every control`,
            missed.length === 0,
            missed.length ? missed.slice(0, 3).join(' | ') : `${reached.size} stops`,
          );
          check(
            `${tag}: every focus stop shows a ring`,
            noRing.length === 0,
            noRing.slice(0, 5).join(', '),
          );
          check(
            `${tag}: focus is never off screen`,
            offScreen.length === 0,
            offScreen.slice(0, 5).join(', '),
          );
        }
      }
    } catch (error) {
      check(
        `${tag}: the screen loaded`,
        false,
        error instanceof Error ? error.message.split('\n')[0] : String(error),
      );
    }
  }
  await context.close();
}

// The PDF tools by keyboard alone: a page moved with Alt and an arrow, and a
// box added, moved and removed without a mouse.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${base}/w/pdf/organize/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles(pdfFile('statement.pdf', letter));
    const first = page.getByRole('button', { name: /^Page 1, page 1 of the original/ });
    await first.focus();
    await page.keyboard.press('Alt+ArrowRight');
    check(
      'keyboard: Alt and an arrow move a page, and focus goes with it',
      await page
        .waitForFunction(
          () =>
            /^Page 2, page 1 of the original/.test(
              document.activeElement?.getAttribute('aria-label') ?? '',
            ),
          null,
          { timeout: 5000 },
        )
        .then(
          () => true,
          () => false,
        ),
    );

    await page.goto(`${base}/w/pdf/redact/`, { waitUntil: 'networkidle' });
    await page
      .locator('input[type=file]')
      .setInputFiles(pdfFile('statement.pdf', letter));
    await page.getByRole('button', { name: 'Add a black box' }).focus();
    await page.keyboard.press('Enter');
    const box = page.getByRole('button', { name: /^black box 1:/ });
    const where = () => box.getAttribute('aria-label');
    const before = await where();
    await box.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const after = await where();
    check(
      'keyboard: a box moves and grows with the arrow keys',
      before !== after,
      after ?? '',
    );
    await page.keyboard.press('Delete');
    check(
      'keyboard: Delete removes the box',
      (await page.getByRole('button', { name: /^black box 1:/ }).count()) === 0,
    );
  } catch (error) {
    check(
      'keyboard: the PDF tools ran',
      false,
      error instanceof Error ? error.message.split('\n')[0] : String(error),
    );
  }
  await context.close();
}

// Reduced motion: nothing that moves or resizes is animated.
{
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const moving = [];
  for (const path of ['/', '/w/images/to-pdf/', '/w/images/scan/', '/w/pdf/organize/']) {
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    moving.push(
      ...(await page.evaluate(() =>
        [...document.querySelectorAll('*')]
          .map((el) => {
            const s = getComputedStyle(el);
            const props = s.transitionProperty.split(',').map((p) => p.trim());
            const durations = s.transitionDuration.split(',').map((d) => parseFloat(d));
            const animated =
              s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01;
            const motion = props.some(
              (p, i) =>
                (durations[i] ?? durations[0]) > 0.01 &&
                /^(all|transform|translate|scale|rotate|top|left|right|bottom|width|height|margin|inset)/.test(
                  p,
                ),
            );
            return motion || animated
              ? `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`
              : '';
          })
          .filter(Boolean),
      )),
    );
  }
  check(
    'with reduced motion, nothing moves or resizes',
    moving.length === 0,
    [...new Set(moving)].slice(0, 5).join(', '),
  );
  await context.close();
}

await browser.close();
const notFound = [...new Set(missing)];
check('every asset was found', notFound.length === 0, notFound.slice(0, 5).join(', '));
close();
if (finish() > 0) process.exit(1);
