// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  HASH_HEADER,
  SHARED_CACHE,
  cacheName,
  createWorker,
  digest,
  fileFor,
  groupOf,
  type Precache,
  type PrecacheEntry,
} from './sw-core';

const ORIGIN = 'https://example.test';

/** CacheStorage in memory, close enough to the browser's for these paths. */
class FakeCache {
  store = new Map<string, Response>();
  async match(key: string | Request) {
    const url = typeof key === 'string' ? key : key.url;
    return this.store.get(url)?.clone();
  }
  async put(key: string | Request, response: Response) {
    this.store.set(typeof key === 'string' ? key : key.url, response);
  }
  async delete(key: string | Request) {
    return this.store.delete(typeof key === 'string' ? key : key.url);
  }
  async keys() {
    return [...this.store.keys()].map((url) => new Request(url));
  }
}
class FakeCaches {
  named = new Map<string, FakeCache>();
  async open(name: string) {
    if (!this.named.has(name)) this.named.set(name, new FakeCache());
    return this.named.get(name)!;
  }
  async keys() {
    return [...this.named.keys()];
  }
  async delete(name: string) {
    return this.named.delete(name);
  }
}

const hashOf = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 16);

/** A tiny site: a page, its script, an engine, the text reader and the 404. */
function site(files: Record<string, string>, base = '/Recast'): Precache {
  const entries: PrecacheEntry[] = Object.entries(files).map(([path, body]) => ({
    url: `${base}/${path}`,
    hash: hashOf(body),
    group: groupOf(path)!,
    bytes: body.length,
  }));
  return { version: hashOf(JSON.stringify(entries)).slice(0, 12), base, entries };
}

const FILES = {
  'index.html': '<p>home</p>',
  'matrix/index.html': '<p>matrix</p>',
  'index.txt': 'rsc',
  '_next/static/app.js': 'app()',
  '404.html': '<p>not here</p>',
  'recast-worker/convert.worker.js': 'worker()',
  'recast-worker/ocr/eng.traineddata.gz': 'model',
  'fonts/NotoSansJP.ttf': 'font',
};

/** A server holding `files`, counting what is asked of it. */
function server(files: Record<string, string>, base = '/Recast') {
  const asked: string[] = [];
  let offline = false;
  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input : input.url,
    );
    asked.push(url.pathname);
    if (offline) throw new TypeError('offline');
    const path = url.pathname.slice(base.length + 1);
    const body = files[path];
    if (body === undefined) return new Response('missing', { status: 404 });
    return new Response(body, { headers: { 'content-type': 'text/plain' } });
  }) as typeof fetch;
  return {
    fetch: fetchFn,
    asked,
    goOffline: () => {
      offline = true;
    },
  };
}

describe('groups', () => {
  it('sorts every part of the export', () => {
    expect(groupOf('index.html')).toBe('shell');
    expect(groupOf('_next/static/chunks/a.js')).toBe('shell');
    expect(groupOf('w/pdf/merge/index.txt')).toBe('shell');
    expect(groupOf('manifest.webmanifest')).toBe('shell');
    expect(groupOf('recast-worker/convert.worker.js')).toBe('engine');
    expect(groupOf('recast-worker/pdfjs/pdf.worker.mjs')).toBe('engine');
    expect(groupOf('recast-worker/ocr/tesseract-core-lstm.wasm')).toBe('ocr');
    expect(groupOf('fonts/NotoSansKR.ttf')).toBe('cjk');
  });

  it('leaves the design boards out of the offline copy', () => {
    expect(groupOf('design/v4-options.html')).toBeNull();
  });

  it('leaves out the worker itself and what a host never serves', () => {
    expect(groupOf('sw.js')).toBeNull();
    expect(groupOf('.nojekyll')).toBeNull();
    expect(groupOf('_next/static/a.js.map')).toBeNull();
  });

  it('answers a folder with its index page, as the host does', () => {
    expect(fileFor('/Recast/')).toBe('/Recast/index.html');
    expect(fileFor('/Recast/w/pdf/merge/')).toBe('/Recast/w/pdf/merge/index.html');
    expect(fileFor('/Recast/icon.svg')).toBe('/Recast/icon.svg');
  });

  it('digests the way the build does', async () => {
    const bytes = new TextEncoder().encode('hello');
    expect(await digest(bytes.buffer)).toBe(hashOf('hello'));
  });
});

describe('deciding what to answer', () => {
  const worker = createWorker({
    caches: new FakeCaches() as unknown as CacheStorage,
    fetch: server(FILES).fetch,
    origin: ORIGIN,
    precache: site(FILES),
  });
  const ask = (path: string, method = 'GET', mode = 'no-cors') =>
    worker.decide({ method, url: `${ORIGIN}${path}`, mode });

  it('answers the site’s own files from the cache', () => {
    expect(ask('/Recast/').kind).toBe('cached');
    expect(ask('/Recast/matrix/', 'GET', 'navigate').kind).toBe('cached');
    expect(ask('/Recast/_next/static/app.js').kind).toBe('cached');
  });

  it('ignores the query a client navigation adds', () => {
    const decision = ask('/Recast/index.txt?_rsc=abc123');
    expect(decision.kind).toBe('cached');
  });

  it('sends a folder without its slash to the folder, as the host does', () => {
    expect(ask('/Recast/matrix', 'GET', 'navigate')).toEqual({
      kind: 'redirect',
      to: '/Recast/matrix/',
    });
  });

  it('takes the share sheet’s post and nothing else that is not a read', () => {
    expect(ask('/Recast/share/', 'POST').kind).toBe('share');
    expect(ask('/Recast/other/', 'POST').kind).toBe('pass');
    expect(ask('/Recast/index.html', 'PUT').kind).toBe('pass');
  });

  it('leaves other sites and other paths alone', () => {
    expect(
      worker.decide({ method: 'GET', url: 'https://else.test/x', mode: 'cors' }).kind,
    ).toBe('pass');
    expect(ask('/Other/index.html').kind).toBe('pass');
    expect(ask('/Recast/not-built.js').kind).toBe('pass');
  });

  it('sends an unknown page to the network, with the 404 page offline', () => {
    expect(ask('/Recast/nowhere/', 'GET', 'navigate').kind).toBe('page-or-404');
  });
});

describe('installing and keeping', () => {
  it('keeps the whole shell on install, and only the shell', async () => {
    const caches = new FakeCaches();
    const net = server(FILES);
    const precache = site(FILES);
    const worker = createWorker({
      caches: caches as unknown as CacheStorage,
      fetch: net.fetch,
      origin: ORIGIN,
      precache,
    });
    await worker.install();
    const kept = (await (await caches.open(cacheName(precache.version))).keys()).map(
      (r) => new URL(r.url).pathname,
    );
    expect(kept.sort()).toEqual(
      [
        '/Recast/404.html',
        '/Recast/_next/static/app.js',
        '/Recast/index.html',
        '/Recast/index.txt',
        '/Recast/matrix/index.html',
      ].sort(),
    );
    const status = await worker.status();
    expect(status.shell.have).toBe(status.shell.total);
    expect(status.engine.have).toBe(0);
  });

  it('fails the install rather than keep half a site', async () => {
    const files = { ...FILES };
    const precache = site(files);
    delete (files as Record<string, string>)['matrix/index.html'];
    const worker = createWorker({
      caches: new FakeCaches() as unknown as CacheStorage,
      fetch: server(files).fetch,
      origin: ORIGIN,
      precache,
    });
    await expect(worker.install()).rejects.toThrow(
      '1 files of the site could not be kept',
    );
  });

  it('refuses a stale copy from the host, asking past every cache once more', async () => {
    const precache = site(FILES);
    const stale = { ...FILES, 'index.html': '<p>yesterday</p>' };
    const net = server(stale);
    const worker = createWorker({
      caches: new FakeCaches() as unknown as CacheStorage,
      fetch: net.fetch,
      origin: ORIGIN,
      precache,
    });
    await expect(worker.install()).rejects.toThrow();
    expect(net.asked.filter((p) => p === '/Recast/index.html')).toHaveLength(2);
  });

  it('copies unchanged files from the last version instead of downloading them', async () => {
    const caches = new FakeCaches();
    const first = site(FILES);
    const old = createWorker({
      caches: caches as unknown as CacheStorage,
      fetch: server(FILES).fetch,
      origin: ORIGIN,
      precache: first,
    });
    await old.install();

    const changed = { ...FILES, '_next/static/app.js': 'app2()' };
    const second = site(changed);
    const net = server(changed);
    const next = createWorker({
      caches: caches as unknown as CacheStorage,
      fetch: net.fetch,
      origin: ORIGIN,
      precache: second,
    });
    await next.install();
    expect(net.asked).toEqual(['/Recast/_next/static/app.js']);
    const page = await (
      await caches.open(cacheName(second.version))
    ).match(`${ORIGIN}/Recast/_next/static/app.js`);
    expect(await page!.text()).toBe('app2()');
    expect(page!.headers.get(HASH_HEADER)).toBe(hashOf('app2()'));
  });

  it('keeps this version and the one before, and drops the rest', async () => {
    const caches = new FakeCaches();
    for (const v of ['recast-va', 'recast-vb', 'recast-vc']) await caches.open(v);
    await caches.open(SHARED_CACHE);
    await caches.open('someone-else');
    const precache = { ...site(FILES), version: 'd' };
    const worker = createWorker({
      caches: caches as unknown as CacheStorage,
      fetch: server(FILES).fetch,
      origin: ORIGIN,
      precache,
    });
    await caches.open(worker.current);
    await worker.activate();
    expect((await caches.keys()).sort()).toEqual(
      ['recast-vc', 'recast-vd', SHARED_CACHE, 'someone-else'].sort(),
    );
  });

  it('keeps the engines, then the optional parts, when asked', async () => {
    const caches = new FakeCaches();
    const precache = site(FILES);
    const worker = createWorker({
      caches: caches as unknown as CacheStorage,
      fetch: server(FILES).fetch,
      origin: ORIGIN,
      precache,
    });
    await worker.install();
    expect(await worker.warm(['engine'])).toBe(0);
    let status = await worker.status();
    expect(status.engine.have).toBe(1);
    expect(status.ocr.have).toBe(0);
    await worker.warm(['ocr', 'cjk']);
    status = await worker.status();
    expect(status.ocr.have).toBe(status.ocr.total);
    expect(status.cjk.haveBytes).toBe(status.cjk.totalBytes);
  });
});

describe('answering', () => {
  async function installed(files = FILES) {
    const caches = new FakeCaches();
    const net = server(files);
    const precache = site(files);
    const worker = createWorker({
      caches: caches as unknown as CacheStorage,
      fetch: net.fetch,
      origin: ORIGIN,
      precache,
    });
    await worker.install();
    net.asked.length = 0;
    return { worker, net, caches, precache };
  }
  const entry = (precache: Precache, path: string) =>
    precache.entries.find((e) => e.url === `/Recast/${path}`)!;

  it('answers a kept page with no network at all', async () => {
    const { worker, net, precache } = await installed();
    net.goOffline();
    const response = await worker.cached(
      entry(precache, 'matrix/index.html'),
      new Request(`${ORIGIN}/Recast/matrix/`),
    );
    expect(await response.text()).toBe('<p>matrix</p>');
    expect(net.asked).toEqual([]);
  });

  it('keeps an optional part the first time it is used', async () => {
    const { worker, net, precache } = await installed();
    const model = entry(precache, 'recast-worker/ocr/eng.traineddata.gz');
    const first = await worker.cached(model, new Request(`${ORIGIN}${model.url}`));
    expect(await first.text()).toBe('model');
    net.goOffline();
    const again = await worker.cached(model, new Request(`${ORIGIN}${model.url}`));
    expect(await again.text()).toBe('model');
    expect((await worker.status()).ocr.have).toBe(1);
  });

  it('serves the site’s 404 page for an unknown page offline', async () => {
    const { worker, net } = await installed();
    net.goOffline();
    const response = await worker.pageOr404(new Request(`${ORIGIN}/Recast/nowhere/`));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('<p>not here</p>');
  });

  it('keeps shared files in this browser and sends the page to open them', async () => {
    const { worker, net, caches } = await installed();
    const form = new FormData();
    form.append(
      'files',
      new File(['%PDF-1.7'], 'Lease, final.pdf', { type: 'application/pdf' }),
    );
    form.append('files', new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' }));
    form.append('title', 'not a file');
    const response = await worker.share(
      new Request(`${ORIGIN}/Recast/share/`, { method: 'POST', body: form }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${ORIGIN}/Recast/open/?shared=2`);
    const shared = await caches.open(SHARED_CACHE);
    const kept = await shared.match(`${ORIGIN}/Recast/__shared/0`);
    expect(decodeURIComponent(kept!.headers.get('x-name')!)).toBe('Lease, final.pdf');
    expect(await kept!.text()).toBe('%PDF-1.7');
    // The post never reached the network: there is nobody there to take it.
    expect(net.asked).toEqual([]);
  });

  it('replaces an earlier share rather than piling them up', async () => {
    const { worker, caches } = await installed();
    for (const names of [['a.pdf', 'b.pdf', 'c.pdf'], ['d.pdf']]) {
      const form = new FormData();
      for (const name of names) form.append('files', new File(['x'], name));
      await worker.share(
        new Request(`${ORIGIN}/Recast/share/`, { method: 'POST', body: form }),
      );
    }
    expect(await (await caches.open(SHARED_CACHE)).keys()).toHaveLength(1);
  });

  it('takes a share that carried no files', async () => {
    const { worker } = await installed();
    const form = new FormData();
    form.append('text', 'just words');
    const response = await worker.share(
      new Request(`${ORIGIN}/Recast/share/`, { method: 'POST', body: form }),
    );
    expect(response.headers.get('location')).toBe(`${ORIGIN}/Recast/open/?shared=0`);
  });

  it('ignores the empty part a form sends when nothing was chosen', async () => {
    const { worker } = await installed();
    const form = new FormData();
    form.append('files', new File([], ''));
    const response = await worker.share(
      new Request(`${ORIGIN}/Recast/share/`, { method: 'POST', body: form }),
    );
    expect(response.headers.get('location')).toBe(`${ORIGIN}/Recast/open/?shared=0`);
  });

  it('still keeps an empty file that has a name, so the page can say it is empty', async () => {
    const { worker } = await installed();
    const form = new FormData();
    form.append('files', new File([], 'empty.pdf', { type: 'application/pdf' }));
    const response = await worker.share(
      new Request(`${ORIGIN}/Recast/share/`, { method: 'POST', body: form }),
    );
    expect(response.headers.get('location')).toBe(`${ORIGIN}/Recast/open/?shared=1`);
  });
});
