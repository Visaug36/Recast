import { CACHE_PREFIX, HASH_HEADER, SHARED_CACHE } from './constants';

export { CACHE_PREFIX, HASH_HEADER, SHARED_CACHE };

/**
 * What Recast's service worker does, as plain functions over the caches and
 * `fetch` it is given, so the whole of it runs under test without a browser.
 * `sw.ts` is the thin part that hands it the worker's real ones.
 *
 * The promise it keeps is the same one as the rest of Recast: it only ever
 * reads from this site. It never sends a file anywhere. A shared file goes from
 * the share sheet into this browser's own cache storage and straight back out
 * to the page that asked for it.
 */

/**
 * The four parts of the site, by when they are kept for offline.
 *
 * - `shell`: every page and its scripts. Kept when the worker installs, and
 *   the install fails rather than keep half of them.
 * - `engine`: the conversion engines, PDF reader and PDF tools. Kept right
 *   after, while the tab is open, unless the browser asks to save data.
 * - `ocr`: the text reader, about 8 MB. Kept the first time it is used, or
 *   when asked for.
 * - `cjk`: the Chinese, Japanese and Korean fonts, about 7 MB. The same.
 */
export type Group = 'shell' | 'engine' | 'ocr' | 'cjk';

export interface PrecacheEntry {
  /** The path, base path included: `/Recast/w/pdf/merge/index.html`. */
  url: string;
  /** The first 16 hex digits of the file's SHA-256. */
  hash: string;
  group: Group;
  bytes: number;
}

export interface Precache {
  /** Changes whenever any file does. Names the cache. */
  version: string;
  /** `''` or `/Recast`. */
  base: string;
  entries: PrecacheEntry[];
}

/** Which group a file in the export belongs to, or null to leave it out. */
export function groupOf(path: string): Group | null {
  const p = path.replace(/^\/+/, '');
  if (p === 'sw.js' || p === '.nojekyll' || p.endsWith('.map')) return null;
  // The design boards are published beside the app for review, not part of
  // it: half a megabyte of embedded fonts nobody using Recast needs offline.
  if (p.startsWith('design/')) return null;
  if (p.startsWith('recast-worker/ocr/')) return 'ocr';
  if (p.startsWith('recast-worker/')) return 'engine';
  if (p.startsWith('fonts/')) return 'cjk';
  return 'shell';
}

/**
 * The file a request for `pathname` is answered with, as the static host
 * would: a folder is its `index.html`.
 */
export function fileFor(pathname: string): string {
  if (pathname.endsWith('/')) return `${pathname}index.html`;
  return pathname;
}

export function cacheName(version: string): string {
  return `${CACHE_PREFIX}${version}`;
}

/** Short hex SHA-256, the same digits the build writes. */
export async function digest(bytes: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Env {
  caches: CacheStorage;
  fetch: typeof fetch;
  /** The worker's own origin, to make cache keys absolute. */
  origin: string;
  precache: Precache;
}

export interface GroupStatus {
  have: number;
  total: number;
  haveBytes: number;
  totalBytes: number;
}

export type Status = Record<Group, GroupStatus>;

export type Decision =
  | { kind: 'cached'; entry: PrecacheEntry }
  | { kind: 'redirect'; to: string }
  | { kind: 'share' }
  | { kind: 'page-or-404' }
  | { kind: 'pass' };

export function createWorker(env: Env) {
  const { precache, origin } = env;
  const current = cacheName(precache.version);
  const byUrl = new Map(precache.entries.map((e) => [e.url, e]));
  const abs = (path: string) => new URL(path, origin).href;

  /** Copies of `entry` this browser already has, in an older version's cache. */
  async function fromOlder(entry: PrecacheEntry): Promise<Response | undefined> {
    for (const name of await env.caches.keys()) {
      if (!name.startsWith(CACHE_PREFIX) || name === current) continue;
      const cache = await env.caches.open(name);
      const hit = await cache.match(abs(entry.url));
      if (hit && hit.headers.get(HASH_HEADER) === entry.hash) return hit;
    }
    return undefined;
  }

  /**
   * Fetches `entry` and checks it is the version this worker was built with.
   *
   * GitHub Pages caches for ten minutes, so straight after a deploy it can
   * still hand out the old file. A file whose digest is wrong is fetched once
   * more past every cache, and if it is still wrong it is not kept: keeping
   * it would mix two versions of the site, which breaks in ways nobody could
   * trace.
   */
  async function fetchChecked(entry: PrecacheEntry): Promise<Response | undefined> {
    for (const cache of ['no-cache', 'reload'] as const) {
      let response: Response;
      try {
        response = await env.fetch(abs(entry.url), { cache });
      } catch {
        return undefined;
      }
      if (!response.ok) return undefined;
      const bytes = await response.arrayBuffer();
      if ((await digest(bytes)) !== entry.hash) continue;
      const headers = new Headers(response.headers);
      headers.set(HASH_HEADER, entry.hash);
      return new Response(bytes, { status: 200, headers });
    }
    return undefined;
  }

  /** Puts every entry in the current cache. Returns how many could not be. */
  async function fill(entries: PrecacheEntry[]): Promise<number> {
    const cache = await env.caches.open(current);
    let missed = 0;
    let next = 0;
    async function lane() {
      while (next < entries.length) {
        const entry = entries[next++]!;
        if (await cache.match(abs(entry.url))) continue;
        const response = (await fromOlder(entry)) ?? (await fetchChecked(entry));
        if (response) await cache.put(abs(entry.url), response);
        else missed++;
      }
    }
    await Promise.all(Array.from({ length: 6 }, lane));
    return missed;
  }

  const inGroups = (groups: readonly Group[]) =>
    precache.entries.filter((e) => groups.includes(e.group));

  return {
    current,

    /** Install: the shell or nothing. */
    async install(): Promise<void> {
      const missed = await fill(inGroups(['shell']));
      if (missed > 0) throw new Error(`${missed} files of the site could not be kept`);
    },

    /**
     * Activate: drop every version but this one and the one before it. The
     * one before is kept because a tab opened on it may still ask for one of
     * its scripts before it reloads.
     */
    async activate(): Promise<void> {
      const ours = (await env.caches.keys()).filter(
        (name) => name.startsWith(CACHE_PREFIX) && name !== current,
      );
      for (const name of ours.slice(0, -1)) await env.caches.delete(name);
    },

    /** Keeps the given groups. Returns how many files could not be kept. */
    warm(groups: readonly Group[]): Promise<number> {
      return fill(inGroups(groups));
    },

    async status(): Promise<Status> {
      const cache = await env.caches.open(current);
      const kept = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
      const blank = (): GroupStatus => ({
        have: 0,
        total: 0,
        haveBytes: 0,
        totalBytes: 0,
      });
      const status: Status = {
        shell: blank(),
        engine: blank(),
        ocr: blank(),
        cjk: blank(),
      };
      for (const entry of precache.entries) {
        const g = status[entry.group];
        g.total++;
        g.totalBytes += entry.bytes;
        if (kept.has(entry.url)) {
          g.have++;
          g.haveBytes += entry.bytes;
        }
      }
      return status;
    },

    /** What to do with a request. Pure, so it is tested on its own. */
    decide(request: { method: string; url: string; mode: string }): Decision {
      const url = new URL(request.url);
      if (url.origin !== origin) return { kind: 'pass' };
      const inScope =
        url.pathname === precache.base ||
        url.pathname.startsWith(`${precache.base}/`) ||
        precache.base === '';
      if (!inScope) return { kind: 'pass' };
      if (request.method === 'POST' && url.pathname === `${precache.base}/share/`)
        return { kind: 'share' };
      if (request.method !== 'GET') return { kind: 'pass' };
      const entry = byUrl.get(fileFor(url.pathname));
      if (entry) return { kind: 'cached', entry };
      // `/Recast/matrix` is `/Recast/matrix/` to the host, which redirects.
      if (request.mode === 'navigate' && byUrl.has(`${url.pathname}/index.html`))
        return { kind: 'redirect', to: `${url.pathname}/${url.search}` };
      if (request.mode === 'navigate') return { kind: 'page-or-404' };
      return { kind: 'pass' };
    },

    /**
     * Answers a kept file from the cache, newest version first, and keeps it
     * on the way past when it was not kept yet. Anything the cache cannot
     * answer goes to the network as it would have without a worker.
     */
    async cached(entry: PrecacheEntry, request: Request): Promise<Response> {
      const cache = await env.caches.open(current);
      const hit = (await cache.match(abs(entry.url))) ?? (await fromOlder(entry));
      if (hit) return hit;
      const fresh = await fetchChecked(entry);
      if (fresh) {
        await cache.put(abs(entry.url), fresh.clone());
        return fresh;
      }
      return env.fetch(request);
    },

    /** A page that is not in the list: the network, or the site's 404. */
    async pageOr404(request: Request): Promise<Response> {
      try {
        return await env.fetch(request);
      } catch {
        const page = byUrl.get(`${precache.base}/404.html`);
        const cache = await env.caches.open(current);
        const hit = page ? await cache.match(abs(page.url)) : undefined;
        if (!hit) return Response.error();
        return new Response(hit.body, { status: 404, headers: hit.headers });
      }
    },

    /**
     * The share target. The share sheet posts the files here; they go into
     * this browser's cache under `__shared/`, and the open page takes them
     * out again and deletes them. Nothing is sent: there is no server behind
     * `/share/`, and the post never leaves the worker.
     */
    async share(request: Request): Promise<Response> {
      let files: File[] = [];
      try {
        const form = await request.formData();
        // A form with nothing chosen still sends one part: no name, no bytes.
        files = form
          .getAll('files')
          .filter((f): f is File => typeof f !== 'string')
          .filter((f) => f.name !== '' || f.size > 0);
      } catch {
        files = [];
      }
      const cache = await env.caches.open(SHARED_CACHE);
      for (const key of await cache.keys()) await cache.delete(key);
      let i = 0;
      for (const file of files) {
        await cache.put(
          abs(`${precache.base}/__shared/${i++}`),
          new Response(file, {
            headers: {
              'content-type': file.type || 'application/octet-stream',
              'x-name': encodeURIComponent(file.name || `shared-${i}`),
              'x-modified': String(file.lastModified || Date.now()),
            },
          }),
        );
      }
      return Response.redirect(abs(`${precache.base}/open/?shared=${files.length}`), 303);
    },
  };
}

export type RecastWorker = ReturnType<typeof createWorker>;
