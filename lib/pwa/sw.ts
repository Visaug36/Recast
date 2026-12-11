/**
 * Recast's service worker. `scripts/build-sw.mjs` bundles this into `out/sw.js`
 * after the site is built, with the list of the site's files and their digests
 * written in as `__RECAST_PRECACHE__`.
 *
 * Everything it does is in `sw-core.ts`. This file only connects the worker's
 * events to it. The worker's own types are not in the page's TypeScript
 * library, so the few it needs are written out here.
 */
import { createWorker, type Group, type Precache } from './sw-core';

declare const __RECAST_PRECACHE__: Precache;

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response> | Response): void;
}
interface MessageEventLike extends ExtendableEvent {
  data: unknown;
  ports: readonly MessagePort[];
}
interface WorkerScope {
  location: Location;
  caches: CacheStorage;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', fn: (e: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', fn: (e: FetchEvent) => void): void;
  addEventListener(type: 'message', fn: (e: MessageEventLike) => void): void;
}

const scope = self as unknown as WorkerScope;
const worker = createWorker({
  caches: scope.caches,
  fetch: (input, init) => fetch(input, init),
  origin: scope.location.origin,
  precache: __RECAST_PRECACHE__,
});

scope.addEventListener('install', (event) => {
  event.waitUntil(worker.install());
});

scope.addEventListener('activate', (event) => {
  event.waitUntil(worker.activate().then(() => scope.clients.claim()));
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const decision = worker.decide(request);
  switch (decision.kind) {
    case 'cached':
      event.respondWith(worker.cached(decision.entry, request));
      return;
    case 'redirect':
      event.respondWith(Response.redirect(decision.to, 301));
      return;
    case 'share':
      event.respondWith(worker.share(request));
      return;
    case 'page-or-404':
      event.respondWith(worker.pageOr404(request));
      return;
    case 'pass':
      return;
  }
});

const GROUPS: readonly Group[] = ['shell', 'engine', 'ocr', 'cjk'];

/**
 * Messages from the page. Each answers on the port it came with.
 *
 * - `skip-waiting`: the person pressed Reload on the new-version notice.
 * - `status`: how much of each group is kept, for the offline line.
 * - `warm`: keep these groups now.
 */
scope.addEventListener('message', (event) => {
  const data = (event.data ?? {}) as { type?: string; groups?: unknown };
  const port = event.ports[0];
  if (data.type === 'skip-waiting') {
    event.waitUntil(scope.skipWaiting());
    return;
  }
  if (data.type === 'status') {
    event.waitUntil(worker.status().then((status) => port?.postMessage({ status })));
    return;
  }
  if (data.type === 'warm' && Array.isArray(data.groups)) {
    const groups = data.groups.filter((g): g is Group => GROUPS.includes(g as Group));
    event.waitUntil(
      worker
        .warm(groups)
        .then((missed) =>
          worker.status().then((status) => port?.postMessage({ status, missed })),
        )
        .catch(() => port?.postMessage({ missed: -1 })),
    );
  }
});
