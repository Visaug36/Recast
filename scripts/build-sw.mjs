/**
 * Writes `out/sw.js`, Recast's service worker, after `next build`.
 *
 * It walks the finished export, sorts every file into the group that decides
 * when it is kept for offline (see `lib/pwa/sw-core.ts`), records each file's
 * SHA-256, and bundles the worker with that list written in. The list is
 * computed from what was built, never hand-written, so a page or a chunk added
 * later is kept for offline without anybody remembering to list it.
 *
 * The version is a digest of the whole list. If no file changed, the worker is
 * byte-for-byte the same and the browser sees no update; if one did, the
 * browser installs the new worker, which copies every unchanged file across
 * from the old cache and downloads only what changed.
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** `groupOf` from the worker's own source, so both sides agree. */
const core = await build({
  entryPoints: [join(root, 'lib/pwa/sw-core.ts')],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
});
const { groupOf } = await import(
  `data:text/javascript;base64,${Buffer.from(core.outputFiles[0].text).toString('base64')}`
);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const entries = [];
for (const file of walk(outDir)) {
  const path = relative(outDir, file).split(sep).join('/');
  const group = groupOf(path);
  if (!group) continue;
  const bytes = readFileSync(file);
  entries.push({
    url: `${base}/${path}`,
    hash: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    group,
    bytes: bytes.length,
  });
}
entries.sort((a, b) => (a.url < b.url ? -1 : 1));

const version = createHash('sha256')
  .update(entries.map((e) => `${e.url} ${e.hash}`).join('\n'))
  .digest('hex')
  .slice(0, 12);

const precache = { version, base, entries };

const sw = await build({
  entryPoints: [join(root, 'lib/pwa/sw.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  legalComments: 'none',
  write: false,
  alias: { '@': root },
  define: { __RECAST_PRECACHE__: JSON.stringify(precache) },
});
writeFileSync(join(outDir, 'sw.js'), sw.outputFiles[0].text);

const mb = (n) => (n / 1e6).toFixed(1);
const summary = {};
for (const e of entries) {
  summary[e.group] ??= { files: 0, bytes: 0 };
  summary[e.group].files++;
  summary[e.group].bytes += e.bytes;
}
console.log(`sw.js — version ${version}, ${entries.length} files`);
for (const [group, { files, bytes }] of Object.entries(summary))
  console.log(`  ${group.padEnd(6)} ${String(files).padStart(4)} files  ${mb(bytes)} MB`);
