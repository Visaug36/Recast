/**
 * Serves the built export the way a static host would, and records every
 * request that asks for something the export does not contain. Shared by the
 * phone and accessibility checks.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  // pdf.js's worker. Browsers refuse a module script with any type but a
  // JavaScript one, and GitHub Pages serves .mjs as JavaScript, so this does.
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/**
 * `overrides` maps a path, base path included, to bytes served in place of the
 * built file: the offline check uses it to publish a "new version" of the
 * service worker without building the site twice.
 */
export async function serve(port, { overrides = new Map() } = {}) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  const missing = [];
  /** Every request that reached the server, as "METHOD /path". */
  const requests = [];
  const server = createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    requests.push(`${req.method} ${url}`);
    if (overrides.has(url)) {
      res.writeHead(200, {
        'content-type': TYPES[extname(url)] ?? 'application/octet-stream',
      });
      return res.end(overrides.get(url));
    }
    const send404 = () => {
      if (url !== '/favicon.ico') missing.push(url);
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    };
    if (basePath && !(url === basePath || url.startsWith(`${basePath}/`)))
      return send404();
    let file = join(outDir, basePath ? url.slice(basePath.length) : url);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return send404();
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    });
    res.end(readFileSync(file));
  });
  // Ends open keep-alive connections too, so a closed server is really gone.
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(port, resolve));
  const origin = `http://localhost:${port}`;
  return {
    origin,
    base: `${origin}${basePath}`,
    missing,
    requests,
    overrides,
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

/** Records every request a page makes, for the privacy checks. */
export function watchNetwork(page, origin) {
  const seen = { offOrigin: [], notRead: [], bodies: [] };
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (!url.startsWith(origin)) seen.offOrigin.push(`${request.method()} ${url}`);
    if (!['GET', 'HEAD'].includes(request.method()))
      seen.notRead.push(`${request.method()} ${url}`);
    const body = request.postData();
    if (body && body.length > 0)
      seen.bodies.push(`${request.method()} ${url} (${body.length} bytes)`);
  });
  return seen;
}

export function checker() {
  const checks = [];
  const check = (name, ok, detail = '') => {
    checks.push({ name, ok });
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  };
  const finish = () => {
    const failed = checks.filter((c) => !c.ok).length;
    console.log(`\n${checks.length - failed}/${checks.length} checks passed.`);
    return failed;
  };
  return { check, finish };
}
