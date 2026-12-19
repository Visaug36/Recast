/// <reference lib="webworker" />

import { sniffOoxml } from '@/lib/files/archive';
import { find } from '@/lib/registry/routing';
import { runRoute } from '@/lib/registry/run-route';
import { installPolyfills } from './polyfills';
import { describeFailure } from '@/lib/registry/shared';
import type { Format, OutputFile, Progress, Warning } from '@/lib/registry/types';
import type { PageRequest, PdfSettings } from '@/lib/images/types';
import type {
  Quad,
  ScanDetection,
  ScanFilter,
  ScanPageRequest,
  ScanSettings,
} from '@/lib/scan/types';
import type { PdfInfo, PdfToolRequest, PdfToolResult, Word } from '@/lib/pdf/types';
import type { OcrRequest, OcrResult } from '@/lib/ocr/types';
import type { ImageEditRequest, ImageEditResult } from '@/lib/images/tools';
import type { DocBlock } from '@/lib/text/doc';

installPolyfills();

export interface ConvertRequest {
  kind?: 'convert';
  jobId: string;
  file: File;
  from: Format;
  to: Format;
}

/**
 * Asks which of the archive formats a ZIP really is.
 *
 * Handled here because answering needs a zip library, and the worker already
 * has one. Doing it on the page would ship a second copy of JSZip to everyone
 * who drops an Office file.
 */
export interface DetectRequest {
  kind: 'detect';
  jobId: string;
  file: File;
}

/**
 * Several photos in, one PDF or one each out. Not a registry edge: see
 * `lib/images/types.ts` for why images sit outside the registry for now.
 */
export interface ImagesPdfRequest {
  kind: 'images-pdf';
  jobId: string;
  pages: PageRequest[];
  settings: PdfSettings;
}

/** Scanner mode: find the page in a new photo and make the copy to edit on. */
export interface ScanDetectRequest {
  kind: 'scan-detect';
  jobId: string;
  file: File;
}

/** Scanner mode: the flattened, filtered page at preview size. */
export interface ScanPreviewRequest {
  kind: 'scan-preview';
  jobId: string;
  working: Blob;
  quad: Quad;
  filter: ScanFilter;
}

/** Scanner mode: the session's pages into one PDF. */
export interface ScanPdfRequest {
  kind: 'scan-pdf';
  jobId: string;
  pages: ScanPageRequest[];
  settings: ScanSettings;
}

/** The PDF workspace: one tool run on one or more PDFs. */
export interface PdfToolWorkerRequest {
  kind: 'pdf-tool';
  jobId: string;
  request: PdfToolRequest;
}

/** The PDF workspace: page sizes, form fields and details, before a tool runs. */
export interface PdfInfoRequest {
  kind: 'pdf-info';
  jobId: string;
  file: File;
}

/** The PDF workspace: a small picture of every page. */
export interface PdfThumbsRequest {
  kind: 'pdf-thumbs';
  jobId: string;
  file: File;
  width: number;
  /** Which pages, counted from 0; all of them when left out. */
  pages?: number[];
}

/** The annotator: the words on some pages and where they sit. */
export interface PdfWordsRequest {
  kind: 'pdf-words';
  jobId: string;
  file: File;
  pages: number[];
}

/** Reading text: photos, scans or PDFs into text, a searchable PDF or Word. */
export interface OcrWorkerRequest {
  kind: 'ocr';
  jobId: string;
  request: OcrRequest;
}

/** The Images workspace: one image through convert, resize, compress, crop or turn. */
export interface ImageEditWorkerRequest {
  kind: 'image-edit';
  jobId: string;
  request: ImageEditRequest;
}

/** The document editor: the model written as Word or PDF. */
export interface WriteDocumentRequest {
  kind: 'write-document';
  jobId: string;
  blocks: DocBlock[];
  title: string;
  to: 'docx' | 'pdf';
}

export type WorkerRequest =
  | ConvertRequest
  | WriteDocumentRequest
  | ImageEditWorkerRequest
  | OcrWorkerRequest
  | PdfToolWorkerRequest
  | PdfInfoRequest
  | PdfThumbsRequest
  | PdfWordsRequest
  | DetectRequest
  | ImagesPdfRequest
  | ScanDetectRequest
  | ScanPreviewRequest
  | ScanPdfRequest;

export type ConvertResponse =
  | { jobId: string; result: { files: OutputFile[]; warnings?: Warning[] } }
  | { jobId: string; detection: ScanDetection }
  | { jobId: string; preview: Blob }
  | { jobId: string; pdf: PdfToolResult }
  | { jobId: string; info: PdfInfo }
  | { jobId: string; thumbs: Blob[] }
  | { jobId: string; words: Word[][] }
  | { jobId: string; ocr: OcrResult }
  | { jobId: string; edited: ImageEditResult }
  /** `unreadable`: the worker could not decode the picture, so the page may try. */
  | { jobId: string; error: string; unreadable?: boolean }
  | { jobId: string; progress: Progress }
  | { jobId: string; detected: Format | undefined; expanded?: number };

/**
 * Least time between two progress messages, in milliseconds.
 *
 * A 500-page PDF reports 500 times, and each one is a structured clone and a
 * React render for a line of text that a person cannot read that fast anyway.
 * The last state of a phase is always sent — see `send` below — so throttling
 * drops intermediate frames and never the one that matters.
 */
const PROGRESS_MS = 100;

/**
 * Conversions run here so the page keeps responding while a large file is being
 * chewed on. Engines are reached through `engines.ts`, whose every entry is a
 * dynamic import — so the worker starts as a few kilobytes and only pulls in
 * the megabytes a particular pair actually needs.
 */
self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const { jobId } = request;

  const reply = (message: ConvertResponse) => {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(message);
  };

  if (request.kind === 'detect') {
    try {
      const { format, expanded } = await sniffOoxml(request.file);
      reply({ jobId, detected: format, expanded });
    } catch {
      reply({ jobId, detected: undefined });
    }
    return;
  }

  if (request.kind === 'images-pdf') {
    await imagesPdf(request, reply);
    return;
  }

  if (
    request.kind === 'pdf-tool' ||
    request.kind === 'pdf-info' ||
    request.kind === 'pdf-thumbs' ||
    request.kind === 'pdf-words'
  ) {
    await pdfWorkspace(request, reply);
    return;
  }

  if (
    request.kind === 'scan-detect' ||
    request.kind === 'scan-preview' ||
    request.kind === 'scan-pdf'
  ) {
    await scan(request, reply);
    return;
  }

  if (request.kind === 'ocr') {
    await ocr(request, reply);
    return;
  }

  if (request.kind === 'image-edit') {
    await imageEdit(request, reply);
    return;
  }

  if (request.kind === 'write-document') {
    await writeDocument(request, reply);
    return;
  }

  const { file, from, to } = request;

  const route = find(from, to);
  if (!route) {
    reply({ jobId, error: `Recast cannot turn .${from} into .${to}.` });
    return;
  }

  // Throttled, and the pending frame is flushed when the phase, step or unit
  // changes — so "reading page 400 of 500" may be skipped, but the move to
  // "writing the PDF" never is.
  let lastSent = 0;
  let pending: Progress | undefined;

  const send = (progress: Progress) => {
    const now = Date.now();
    const shape = (p: Progress) => `${p.phase}/${p.unit ?? ''}/${p.step ?? ''}`;
    const changed = !pending || shape(pending) !== shape(progress);

    pending = progress;
    if (changed || now - lastSent >= PROGRESS_MS) {
      lastSent = now;
      reply({ jobId, progress });
    }
  };

  try {
    const { files, warnings } = await runRoute(route, file, send);

    if (files.length === 0) {
      reply({ jobId, error: 'The conversion produced nothing. The file may be empty.' });
      return;
    }

    reply({ jobId, result: { files, warnings } });
  } catch (cause) {
    // The interface only ever sees a sentence. The real error goes to the
    // console, where a developer can find it — it never leaves the browser,
    // and it is the only way to diagnose a bad conversion after the fact.
    console.error(`[recast] ${from} → ${to} failed`, cause);
    reply({ jobId, error: describeFailure(cause, from) });
  }
};

/** Throttles progress the same way a conversion does. */
function throttled(send: (progress: Progress) => void) {
  let lastSent = 0;
  let last: Progress | undefined;
  return (progress: Progress) => {
    const now = Date.now();
    const shape = (p: Progress) => `${p.phase}/${p.unit ?? ''}`;
    const changed = !last || shape(last) !== shape(progress);
    last = progress;
    if (changed || now - lastSent >= PROGRESS_MS) {
      lastSent = now;
      send(progress);
    }
  };
}

async function imagesPdf(
  request: ImagesPdfRequest,
  reply: (message: ConvertResponse) => void,
) {
  const { jobId } = request;
  try {
    // Loaded on first use, so pdf-lib is fetched only by someone making a PDF.
    const { imagesToPdf, ImageDecodeError } = await import('@/lib/images/engine');
    try {
      const { files, warnings } = await imagesToPdf(
        request.pages,
        request.settings,
        throttled((progress) => reply({ jobId, progress })),
      );
      reply({ jobId, result: { files, warnings } });
    } catch (cause) {
      console.error('[recast] images → pdf failed', cause);
      reply({
        jobId,
        error:
          cause instanceof ImageDecodeError
            ? `Recast could not open ${cause.filename}. The photo may be damaged, or in a format this browser cannot decode. HEIC photos open in Safari only.`
            : 'Recast could not make the PDF. Try fewer or smaller photos, and if it happens again, the console has the details.',
      });
    }
  } catch (cause) {
    console.error('[recast] images engine failed to load', cause);
    reply({
      jobId,
      error: 'The PDF engine did not load. Reload the page and try again.',
    });
  }
}

async function writeDocument(
  request: WriteDocumentRequest,
  reply: (message: ConvertResponse) => void,
) {
  const { jobId, blocks, title, to } = request;
  let shared: typeof import('@/lib/registry/shared');
  try {
    shared = await import('@/lib/registry/shared');
    const writer = await import('@/lib/text/write');
    const { fileStem } = await import('@/lib/text/doc');
    const name = fileStem(title);
    if (to === 'docx') {
      const bytes = await writer.docToDocx(blocks, name);
      reply({
        jobId,
        result: { files: [shared.outputFile(`${name}.x`, 'docx', bytes)] },
      });
    } else {
      const { bytes, warnings } = await writer.docToPdf(blocks, name);
      reply({
        jobId,
        result: { files: [shared.outputFile(`${name}.x`, 'pdf', bytes)], warnings },
      });
    }
  } catch (cause) {
    console.error('[recast] writing the document failed', cause);
    reply({
      jobId,
      error:
        cause instanceof Error && cause.name === 'RecastError'
          ? cause.message
          : `Recast could not write the ${to === 'docx' ? 'Word file' : 'PDF'}. Try again, and if it happens again, the console has the details.`,
    });
  }
}

async function imageEdit(
  request: ImageEditWorkerRequest,
  reply: (message: ConvertResponse) => void,
) {
  const { jobId } = request;
  let engine: typeof import('@/lib/images/edit');
  let raster: typeof import('@/lib/images/raster');
  try {
    // Loaded on first use: a canvas and a few hundred lines, no PDF library.
    [engine, raster] = await Promise.all([
      import('@/lib/images/edit'),
      import('@/lib/images/raster'),
    ]);
  } catch (cause) {
    console.error('[recast] image tools failed to load', cause);
    reply({
      jobId,
      error: 'The image tools did not load. Reload the page and try again.',
    });
    return;
  }
  const name = request.request.file.name;
  try {
    reply({ jobId, edited: await engine.editImage(request.request) });
  } catch (cause) {
    console.error('[recast] image tool failed', cause);
    reply({
      jobId,
      ...(cause instanceof raster.ImageDecodeError && !request.request.pixels
        ? { unreadable: true }
        : {}),
      error:
        cause instanceof raster.ImageDecodeError
          ? `Recast could not open ${name}. The picture may be damaged, or in a format this browser cannot read. HEIC photos open in Safari only.`
          : cause instanceof engine.EncodeUnsupportedError
            ? `This browser cannot write ${cause.kind === 'webp' ? 'WebP' : cause.kind.toUpperCase()} pictures. Choose another format, or use Chrome, Edge or Firefox.`
            : `Recast could not finish ${name}. Try a smaller size, and if it happens again, the console has the details.`,
    });
  }
}

const SCAN_ENGINE_FAILED = 'The scanner did not load. Reload the page and try again.';

/**
 * Scanner mode. The session code (finding the page, previews) and the PDF code
 * are separate imports, so adding a photo never downloads pdf-lib.
 */
async function scan(
  request: ScanDetectRequest | ScanPreviewRequest | ScanPdfRequest,
  reply: (message: ConvertResponse) => void,
) {
  const { jobId } = request;
  let decodeError: typeof import('@/lib/scan/raster').ScanDecodeError;
  try {
    ({ ScanDecodeError: decodeError } = await import('@/lib/scan/raster'));
  } catch (cause) {
    console.error('[recast] scanner failed to load', cause);
    reply({ jobId, error: SCAN_ENGINE_FAILED });
    return;
  }

  const opened = (cause: unknown) =>
    cause instanceof decodeError
      ? `Recast could not open ${cause.filename}. The photo may be damaged, or in a format this browser cannot decode. HEIC photos open in Safari only.`
      : undefined;

  if (request.kind === 'scan-pdf') {
    let engine: typeof import('@/lib/scan/engine');
    try {
      engine = await import('@/lib/scan/engine');
    } catch (cause) {
      console.error('[recast] scan PDF engine failed to load', cause);
      reply({ jobId, error: SCAN_ENGINE_FAILED });
      return;
    }
    try {
      const { files, warnings } = await engine.scanToPdf(
        request.pages,
        request.settings,
        throttled((progress) => reply({ jobId, progress })),
      );
      reply({ jobId, result: { files, warnings } });
    } catch (cause) {
      console.error('[recast] scan → pdf failed', cause);
      reply({
        jobId,
        error:
          opened(cause) ??
          'Recast could not make the PDF. Try fewer pages at a time, and if it happens again, the console has the details.',
      });
    }
    return;
  }

  let session: typeof import('@/lib/scan/session');
  try {
    session = await import('@/lib/scan/session');
  } catch (cause) {
    console.error('[recast] scan session failed to load', cause);
    reply({ jobId, error: SCAN_ENGINE_FAILED });
    return;
  }
  try {
    if (request.kind === 'scan-detect') {
      reply({ jobId, detection: await session.detectScan(request.file) });
    } else {
      reply({
        jobId,
        preview: await session.previewScan(request.working, request.quad, request.filter),
      });
    }
  } catch (cause) {
    console.error(`[recast] ${request.kind} failed`, cause);
    reply({
      jobId,
      error:
        opened(cause) ??
        (request.kind === 'scan-detect'
          ? 'Recast could not read this photo. Try taking it again.'
          : 'Recast could not draw this page. Try moving a corner.'),
    });
  }
}

/**
 * The PDF workspace. Its engine is one dynamic import, so nobody who only
 * converts documents downloads it, and qpdf's WebAssembly is fetched only when
 * a password tool actually runs.
 */
async function pdfWorkspace(
  request: PdfToolWorkerRequest | PdfInfoRequest | PdfThumbsRequest | PdfWordsRequest,
  reply: (message: ConvertResponse) => void,
) {
  const { jobId } = request;
  const progress = throttled((p) => reply({ jobId, progress: p }));
  let shared: typeof import('@/lib/registry/shared');
  let engine: typeof import('@/lib/pdf/engine');
  let browser: typeof import('@/lib/pdf/browser');
  try {
    [shared, engine, browser] = await Promise.all([
      import('@/lib/registry/shared'),
      import('@/lib/pdf/engine'),
      import('@/lib/pdf/browser'),
    ]);
  } catch (cause) {
    console.error('[recast] pdf engine failed to load', cause);
    reply({ jobId, error: 'The PDF tools did not load. Reload the page and try again.' });
    return;
  }
  try {
    if (request.kind === 'pdf-info') {
      reply({ jobId, info: await engine.inspect(request.file) });
    } else if (request.kind === 'pdf-words') {
      reply({ jobId, words: await browser.pageWords(request.file, request.pages) });
    } else if (request.kind === 'pdf-thumbs') {
      reply({
        jobId,
        thumbs: await browser.thumbnails(
          request.file,
          request.width,
          request.pages,
          progress,
        ),
      });
    } else {
      const result = await engine.runPdfTool(
        request.request,
        browser.browserDeps,
        progress,
      );
      reply({ jobId, pdf: result });
    }
  } catch (cause) {
    // The cause is logged as well: a RecastError carries the plain sentence
    // for the person, the cause carries what actually went wrong.
    console.error(
      `[recast] pdf ${request.kind} failed`,
      cause,
      cause instanceof Error && cause.cause !== undefined ? cause.cause : '',
    );
    reply({
      jobId,
      error:
        cause instanceof shared.RecastError
          ? cause.message
          : 'Recast could not finish this. The file may be damaged, or too large for this browser. The console has the details.',
    });
  }
}

/**
 * Reading text. Tesseract and its model are only fetched by someone who runs
 * it: about 3 MB of WebAssembly and 3 MB of English, from Recast itself.
 */
async function ocr(request: OcrWorkerRequest, reply: (message: ConvertResponse) => void) {
  const { jobId } = request;
  let shared: typeof import('@/lib/registry/shared');
  let engine: typeof import('@/lib/ocr/engine');
  let browser: typeof import('@/lib/ocr/browser');
  let images: typeof import('@/lib/images/engine');
  try {
    [shared, engine, browser, images] = await Promise.all([
      import('@/lib/registry/shared'),
      import('@/lib/ocr/engine'),
      import('@/lib/ocr/browser'),
      import('@/lib/images/engine'),
    ]);
  } catch (cause) {
    console.error('[recast] ocr engine failed to load', cause);
    reply({
      jobId,
      error: 'The text reader did not load. Reload the page and try again.',
    });
    return;
  }
  try {
    const result = await engine.runOcr(
      request.request,
      browser.browserOcrDeps,
      throttled((progress) => reply({ jobId, progress })),
    );
    reply({ jobId, ocr: result });
  } catch (cause) {
    console.error(
      '[recast] ocr failed',
      cause,
      cause instanceof Error && cause.cause !== undefined ? cause.cause : '',
    );
    reply({
      jobId,
      error:
        cause instanceof shared.RecastError
          ? cause.message
          : cause instanceof images.ImageDecodeError
            ? `Recast could not open ${cause.filename}. The photo may be damaged, or in a format this browser cannot decode. HEIC photos open in Safari only.`
            : 'Recast could not read the text. Try fewer or smaller pages, and if it happens again, the console has the details.',
    });
  }
}
