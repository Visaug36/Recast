/**
 * What every v3 browser check shares: the built site served locally, a
 * Chromium page with the network watched, a way to save a download and read
 * it back, and the privacy checks that end every run.
 *
 * The privacy rule is the product: no request may leave the site, nothing may
 * be sent (every request a read, none with a body), and every asset a tool
 * needs must be found on our own origin.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { checker, serve, watchNetwork } from './static-server.mjs';

export async function harness(name, port, { launch = {}, context: extra = {} } = {}) {
  const downloads = join(process.env.SCRATCH ?? '/tmp', `recast-verify-${name}`);
  mkdirSync(downloads, { recursive: true });
  const { origin, base, missing, close } = await serve(port);
  const { check, finish } = checker();
  const browser = await chromium.launch({
    // Media checks make sound without a click; nothing here plays it aloud.
    args: ['--autoplay-policy=no-user-gesture-required'],
    ...launch,
  });
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1280, height: 900 },
    ...extra,
  });
  const page = await context.newPage();
  const net = watchNetwork(page, origin);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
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

  async function explain() {
    const shown = await page
      .locator('[role=alert], [role=status]')
      .allInnerTexts()
      .catch(() => []);
    for (const text of shown.filter(Boolean)) {
      console.log(`     on screen: ${text.slice(0, 300)}`);
    }
    for (const line of said.slice(-8)) console.log(`     ${line}`);
  }

  // A check that stops answering must still end, and say where it stopped.
  const watchdog = setTimeout(
    () => {
      console.log(`\nFAIL ${name}: still running after ten minutes, so stopped here.`);
      process.exit(1);
    },
    10 * 60 * 1000,
  );
  watchdog.unref();

  async function step(title, run, limit = 240000) {
    console.log(`\n${title}`);
    said.length = 0;
    let timer;
    try {
      await Promise.race([
        run(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`stopped after ${limit / 1000} s`)),
            limit,
          );
        }),
      ]);
    } catch (e) {
      check(`${title} ran to the end`, false, e.message.split('\n')[0]);
      await explain().catch(() => {});
    } finally {
      clearTimeout(timer);
    }
  }

  /** Clicks a button that starts a download, and reads the file back. */
  async function save(button, timeout = 120000) {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout }),
      button.click(),
    ]);
    const saved = join(downloads, `${Date.now()}-${file.suggestedFilename()}`);
    await file.saveAs(saved);
    return { name: file.suggestedFilename(), bytes: readFileSync(saved), path: saved };
  }

  async function end() {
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
  }

  return { origin, base, page, context, browser, check, step, save, explain, end };
}

/** Pastes files into the page the way Ctrl or Cmd with V does. */
export async function paste(page, files) {
  await page.evaluate(
    (list) => {
      const data = new DataTransfer();
      for (const { name, type, bytes } of list) {
        data.items.add(new File([new Uint8Array(bytes)], name, { type }));
      }
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true }),
      );
    },
    files.map((f) => ({ ...f, bytes: [...f.bytes] })),
  );
}
