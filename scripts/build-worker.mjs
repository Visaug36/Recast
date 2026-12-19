/**
 * Bundles the conversion worker into public/recast-worker/.
 *
 * Next's bundler does not compile `new Worker(new URL('./x.ts', import.meta.url))`
 * for the client build: it copies the TypeScript source into the output as a
 * static asset. The deployed page would then fetch raw TypeScript, be handed a
 * non-JavaScript MIME type by the host, and fail every conversion — while the
 * dev server, the tests and the build all stayed green. So the worker is built
 * here, explicitly, and referenced by a stable URL.
 *
 * `splitting: true` keeps the engines in separate chunks that are only fetched
 * when a pair actually needs them, which is the same promise the registry's
 * `load()` makes.
 */
import { build } from 'esbuild';
import { cpSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outdir = join(root, 'public', 'recast-worker');

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

const result = await build({
  entryPoints: [join(root, 'lib/workers/convert.worker.ts')],
  outdir,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  metafile: true,
  // Mirrors the "@/*" path alias from tsconfig.json.
  alias: { '@': root },
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  // pptxgenjs and qpdf's loader reach for these on Node; in a browser they
  // never take that path.
  external: [
    'node:https',
    'node:http',
    'node:fs',
    'fs',
    'https',
    'http',
    'path',
    'crypto',
  ],
  loader: { '.png': 'dataurl' },
});

// pdfjs needs its own worker file beside the bundle, so `_pdfread` can resolve
// it relative to its own chunk without knowing anything about the deploy path.
cpSync(
  join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
  join(outdir, 'pdf.worker.mjs'),
);

// What pdf.js needs to draw pages in the PDF tools, served from Recast itself:
// the 14 standard fonts (Foxit's free fonts and Liberation, under their own
// permissive licences, kept beside them) for PDFs that do not embed theirs,
// and the decoders for JBIG2 and JPEG 2000 scans and colour profiles. The
// QuickJS build is left out: Recast never runs a PDF's own JavaScript.
const pdfjsAssets = join(outdir, 'pdfjs');
cpSync(
  join(root, 'node_modules/pdfjs-dist/standard_fonts'),
  join(pdfjsAssets, 'standard_fonts'),
  {
    recursive: true,
  },
);
cpSync(join(root, 'node_modules/pdfjs-dist/wasm'), join(pdfjsAssets, 'wasm'), {
  recursive: true,
  filter: (source) => !/quickjs/.test(source),
});

// qpdf, for the password tools: fetched only when one of them runs.
cpSync(
  join(root, 'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
  join(outdir, 'qpdf.wasm'),
);

// Tesseract, for reading text: the SIMD build and the plain one for browsers
// without SIMD, each fetched only when that browser reads its first page, and
// the English model (tessdata's "best", stored as 8-bit integers: nearly the
// accuracy of the full model at a quarter of the size). It stays gzipped and
// is unpacked in the worker, because a host may serve .gz without saying so.
const ocrAssets = join(outdir, 'ocr');
mkdirSync(ocrAssets, { recursive: true });
for (const build of ['tesseract-core-simd-lstm', 'tesseract-core-lstm']) {
  cpSync(
    join(root, `node_modules/tesseract.js-core/${build}.wasm`),
    join(ocrAssets, `${build}.wasm`),
  );
}
cpSync(
  join(root, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
  join(ocrAssets, 'eng.traineddata.gz'),
);
// Tesseract is Apache-2.0, which asks for its licence to travel with it.
cpSync(join(root, 'node_modules/tesseract.js-core/LICENSE'), join(ocrAssets, 'LICENSE'));

// LAME, for MP3 in the Media tools: the @mediabunny/mp3-encoder package's own
// worker file, copied unchanged and fetched only when someone makes an MP3.
// LAME is LGPL-2.0, so it stays a separate file anyone can replace, with its
// licence beside it, and Recast's code only sends it messages.
const lame = join(outdir, 'lame');
mkdirSync(lame, { recursive: true });
const mp3 = join(root, 'node_modules/@mediabunny/mp3-encoder');
cpSync(
  join(mp3, 'dist/bundles/mediabunny-mp3-encoder.worker.js'),
  join(lame, 'mp3-encoder.worker.js'),
);
cpSync(join(mp3, 'licenses/lame/COPYING'), join(lame, 'COPYING'));
cpSync(join(mp3, 'licenses/lame/LICENSE'), join(lame, 'LICENSE'));

const files = readdirSync(outdir)
  .filter((name) => statSync(join(outdir, name)).isFile())
  .map((name) => ({ name, size: statSync(join(outdir, name)).size }))
  .sort((a, b) => b.size - a.size);

const total = files.reduce((sum, f) => sum + f.size, 0);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

console.log(
  `Worker bundle → public/recast-worker/ (${files.length} files, ${kb(total)})`,
);
for (const file of files.slice(0, 8)) {
  console.log(`  ${kb(file.size).padStart(8)}  ${file.name}`);
}
if (files.length > 8) console.log(`  … and ${files.length - 8} more chunks`);

const entry = files.find((f) => f.name === 'convert.worker.js');
if (!entry) {
  console.error('convert.worker.js was not produced.');
  process.exit(1);
}
if (result.errors.length > 0) process.exit(1);
