import type { ConvertResponse, WorkerRequest } from '@/lib/workers/convert.worker';
import type { ConversionResult, Format, Progress } from '@/lib/registry/types';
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
import { useJobs } from './store';

/** A conversion that has not finished in this long is treated as wedged. */
export const TIMEOUT_MS = 60_000;

/** Opening an archive to identify it should be near-instant. */
export const DETECT_TIMEOUT_MS = 15_000;

let detectCounter = 0;

/** What the worker could tell us about a dropped archive. */
export interface ArchiveAnswer {
  format: Format | undefined;
  /** The archive's unpacked size, when the zip headers recorded it. */
  expanded?: number;
}

/**
 * The worker is built separately into public/recast-worker/ and referenced by
 * URL. Next's bundler does not compile `new Worker(new URL('./x.ts', ...))` for
 * the client build — it copies the TypeScript source through as a static asset,
 * so the deployed page would fetch raw TypeScript and fail every conversion
 * while dev, tests and the build all stayed green. See scripts/build-worker.mjs.
 */
const WORKER_URL = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/recast-worker/convert.worker.js`;

let worker: Worker | null = null;

/**
 * Anything waiting on the current worker that is not a queued conversion.
 *
 * A dedicated worker the browser kills — out of memory, say — fires no event at
 * all, so a caller holding a listener on it would simply wait. Killing the
 * worker settles them instead of leaving them to time out.
 */
const pending = new Set<() => void>();

/** One worker, replaced whenever a job has to be killed. */
function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(WORKER_URL, { type: 'module' });
  }
  return worker;
}

function replaceWorker() {
  worker?.terminate();
  worker = null;
  for (const abandon of [...pending]) abandon();
  pending.clear();
}

/**
 * Conversions are serialised through this promise chain. Running several at
 * once would multiply peak memory on files that are already held whole, and the
 * row states would stop meaning anything.
 */
let queue: Promise<void> = Promise.resolve();

/** Where one round's messages go. A queued conversion reports to the store. */
interface Sink {
  progress: (progress: Progress) => void;
  result: (result: ConversionResult) => void;
  error: (message: string, unreadable?: boolean) => void;
  detection?: (detection: ScanDetection) => void;
  preview?: (preview: Blob) => void;
  pdf?: (result: PdfToolResult) => void;
  info?: (info: PdfInfo) => void;
  thumbs?: (thumbs: Blob[]) => void;
  words?: (words: Word[][]) => void;
  ocr?: (result: OcrResult) => void;
  edited?: (result: ImageEditResult) => void;
}

function storeSink(jobId: string): Sink {
  return {
    progress: (progress) => useJobs.getState().setProgress(jobId, progress),
    result: (result) => useJobs.getState().setResult(jobId, result),
    error: (message) => useJobs.getState().setError(jobId, message),
  };
}

function runOne(
  request: WorkerRequest,
  sink: Sink = storeSink(request.jobId),
): Promise<void> {
  return new Promise<void>((resolve) => {
    const active = getWorker();
    let settled = false;

    // Declared before `restartTimer` runs: the first call clears it, and a
    // `let` read before its initialiser throws rather than reading undefined.
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Returns true when this round is already over, so callers can bail. */
    const finish = () => {
      if (settled) return true;
      settled = true;
      clearTimeout(timer);
      active.removeEventListener('message', onMessage);
      active.removeEventListener('error', onError);
      active.removeEventListener('messageerror', onError);
      resolve();
      return false;
    };

    const onMessage = (event: MessageEvent<ConvertResponse>) => {
      if (event.data.jobId !== request.jobId) return;

      // Progress is not the end of the round: it must not call finish(), and it
      // restarts the clock. A conversion that is visibly getting somewhere is
      // not wedged, and killing it at sixty seconds because a long PDF is still
      // on page 300 would be the wrong answer.
      if ('progress' in event.data) {
        sink.progress(event.data.progress);
        timer = restartTimer();
        return;
      }

      if (finish()) return;

      if ('error' in event.data) {
        sink.error(event.data.error, event.data.unreadable);
      } else if ('result' in event.data) {
        sink.result(event.data.result);
      } else if ('detection' in event.data) {
        sink.detection?.(event.data.detection);
      } else if ('preview' in event.data) {
        sink.preview?.(event.data.preview);
      } else if ('pdf' in event.data) {
        sink.pdf?.(event.data.pdf);
      } else if ('info' in event.data) {
        sink.info?.(event.data.info);
      } else if ('thumbs' in event.data) {
        sink.thumbs?.(event.data.thumbs);
      } else if ('words' in event.data) {
        sink.words?.(event.data.words);
      } else if ('ocr' in event.data) {
        sink.ocr?.(event.data.ocr);
      } else if ('edited' in event.data) {
        sink.edited?.(event.data.edited);
      }
    };

    // `error` is a throw inside the worker; `messageerror` is a message that
    // could not be handed across at all. Both end this job the same way.
    const onError = () => {
      if (finish()) return;
      replaceWorker();
      sink.error(
        'Something went wrong while converting this file. Try a different target format.',
      );
    };

    // A wedged engine would otherwise hold the queue forever, so the worker is
    // killed and rebuilt — later jobs still run.
    function restartTimer() {
      if (timer !== undefined) clearTimeout(timer);
      return setTimeout(() => {
        if (finish()) return;
        replaceWorker();
        sink.error(
          'This file took more than a minute without reporting any progress and was stopped. It may be very large or unusually complex, or this browser may have run out of memory holding it.',
        );
      }, TIMEOUT_MS);
    }

    timer = restartTimer();

    active.addEventListener('message', onMessage);
    active.addEventListener('error', onError);
    active.addEventListener('messageerror', onError);
    active.postMessage(request);
  });
}

export function enqueue(id: string): void {
  queue = queue
    .then(async () => {
      const store = useJobs.getState();
      const job = store.jobs.find((j) => j.id === id);
      if (!job || job.state !== 'queued') return;

      store.setState(id, 'converting');
      await runOne({ jobId: id, file: job.file, from: job.from, to: job.to });
    })
    // A rejection here would leave `queue` permanently rejected, and every job
    // queued afterwards would be skipped in silence — one bad file ending the
    // session. runOne resolves rather than rejects, so this should never fire,
    // which is exactly why it must not be left to chance.
    .catch((cause) => {
      console.error('[recast] job runner failed', cause);
      const job = useJobs.getState().jobs.find((j) => j.id === id);
      if (job && job.state === 'converting') {
        useJobs
          .getState()
          .setError(id, 'Something went wrong while converting this file.');
      }
    });
}

let pdfCounter = 0;

export type PdfOutcome = { result: ConversionResult } | { error: string };

/**
 * Turns photos into a PDF in the worker, in the same line as conversions.
 *
 * One job at a time holds here too: a batch of photos is the heaviest thing
 * Recast does, and running it beside a conversion would double the peak.
 */
export function makePdf(
  pages: PageRequest[],
  settings: PdfSettings,
  onProgress?: (progress: Progress) => void,
): Promise<PdfOutcome> {
  const jobId = `pdf-${pdfCounter++}`;
  return new Promise((resolve) => {
    queue = queue
      .then(() =>
        runOne(
          { kind: 'images-pdf', jobId, pages, settings },
          {
            progress: (progress) => onProgress?.(progress),
            result: (result) => resolve({ result }),
            error: (error) => resolve({ error }),
          },
        ),
      )
      .catch((cause) => {
        console.error('[recast] job runner failed', cause);
        resolve({ error: 'Something went wrong while making the PDF.' });
      });
  });
}

let scanCounter = 0;

/**
 * Puts one scanner job in the line and settles with what it sent back.
 *
 * Scanner jobs share the queue with conversions and PDFs: they are light on
 * their own, but a preview drawn while a twenty-page PDF is being written would
 * hold two photos' pixels at once.
 */
function queueScan<T>(
  request: WorkerRequest,
  pick: (resolve: (value: T | { error: string }) => void) => Partial<Sink>,
  onProgress?: (progress: Progress) => void,
): Promise<T | { error: string }> {
  return new Promise((resolve) => {
    queue = queue
      .then(() =>
        runOne(request, {
          progress: (progress) => onProgress?.(progress),
          result: () => resolve({ error: 'The scanner sent back something unexpected.' }),
          error: (error) => resolve({ error }),
          ...pick(resolve),
        }),
      )
      .catch((cause) => {
        console.error('[recast] job runner failed', cause);
        resolve({ error: 'Something went wrong in the scanner.' });
      });
  });
}

/** Finds the page in a photo and makes the working copy the screen edits on. */
export function detectScan(
  file: File,
): Promise<{ detection: ScanDetection } | { error: string }> {
  return queueScan(
    { kind: 'scan-detect', jobId: `scan-${scanCounter++}`, file },
    (resolve) => ({ detection: (detection) => resolve({ detection }) }),
  );
}

/** The flattened, filtered page at preview size. */
export function previewScan(
  working: Blob,
  quad: Quad,
  filter: ScanFilter,
): Promise<{ preview: Blob } | { error: string }> {
  return queueScan(
    { kind: 'scan-preview', jobId: `scan-${scanCounter++}`, working, quad, filter },
    (resolve) => ({ preview: (preview) => resolve({ preview }) }),
  );
}

/** The session's pages into one PDF. */
export function makeScanPdf(
  pages: ScanPageRequest[],
  settings: ScanSettings,
  onProgress?: (progress: Progress) => void,
): Promise<PdfOutcome> {
  return queueScan<{ result: ConversionResult }>(
    { kind: 'scan-pdf', jobId: `scan-${scanCounter++}`, pages, settings },
    (resolve) => ({ result: (result) => resolve({ result }) }),
    onProgress,
  );
}

/**
 * Asks the worker which OOXML format an archive is.
 *
 * Detection lives in the worker because answering needs a zip library, and the
 * worker already has one — keeping it off the page saves every visitor who
 * drops an Office file a second copy of JSZip.
 *
 * Deliberately not queued behind conversions: dropping a file has to stay
 * responsive, and a detect that waited out a minute-long conversion would be
 * useless. It shares the worker, so it is registered in `pending` and settles
 * immediately if that worker is killed underneath it.
 */
export function detectArchive(file: File): Promise<ArchiveAnswer> {
  return new Promise((resolve) => {
    const jobId = `detect-${detectCounter++}`;
    let settled = false;

    const active = getWorker();

    const finish = (answer: ArchiveAnswer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pending.delete(abandon);
      active.removeEventListener('message', onMessage);
      active.removeEventListener('error', onError);
      active.removeEventListener('messageerror', onError);
      resolve(answer);
    };

    /** The worker went away. Fall back to "cannot tell" rather than waiting. */
    const abandon = () => finish({ format: undefined });

    const onMessage = (event: MessageEvent<ConvertResponse>) => {
      if (event.data.jobId !== jobId) return;
      finish(
        'detected' in event.data
          ? { format: event.data.detected, expanded: event.data.expanded }
          : { format: undefined },
      );
    };

    const onError = () => {
      replaceWorker();
      finish({ format: undefined });
    };

    // A damaged archive should not hold up the drop; fall back to "unreadable".
    const timer = setTimeout(() => finish({ format: undefined }), DETECT_TIMEOUT_MS);

    pending.add(abandon);
    active.addEventListener('message', onMessage);
    active.addEventListener('error', onError);
    active.addEventListener('messageerror', onError);
    active.postMessage({ kind: 'detect', jobId, file } satisfies WorkerRequest);
  });
}

/** Test seam: forget the current worker so the next job builds a fresh one. */
export function resetWorker(): void {
  replaceWorker();
}

let pdfToolCounter = 0;

function queuePdf<T>(
  request: WorkerRequest,
  pick: (resolve: (value: T | { error: string }) => void) => Partial<Sink>,
  onProgress?: (progress: Progress) => void,
): Promise<T | { error: string }> {
  return new Promise((resolve) => {
    queue = queue
      .then(() =>
        runOne(request, {
          progress: (progress) => onProgress?.(progress),
          result: () =>
            resolve({
              error:
                'Recast sent back something unexpected. Reload the page and try again.',
            }),
          error: (error) => resolve({ error }),
          ...pick(resolve),
        }),
      )
      .catch((cause) => {
        console.error('[recast] job runner failed', cause);
        resolve({
          error: 'Something went wrong in this tab. Reload the page and try again.',
        });
      });
  });
}

/** Runs one PDF tool in the worker. */
export function runPdfTool(
  request: PdfToolRequest,
  onProgress?: (progress: Progress) => void,
): Promise<{ result: PdfToolResult } | { error: string }> {
  return queuePdf(
    { kind: 'pdf-tool', jobId: `pdft-${pdfToolCounter++}`, request },
    (resolve) => ({ pdf: (result) => resolve({ result }) }),
    onProgress,
  );
}

/** Page sizes, form fields and details of a PDF. */
export function inspectPdf(file: File): Promise<{ info: PdfInfo } | { error: string }> {
  return queuePdf(
    { kind: 'pdf-info', jobId: `pdft-${pdfToolCounter++}`, file },
    (resolve) => ({ info: (info) => resolve({ info }) }),
  );
}

/** A small picture of every page of a PDF, `width` pixels across. */
export function pdfThumbnails(
  file: File,
  width: number,
  pages?: number[],
  onProgress?: (progress: Progress) => void,
): Promise<{ thumbs: Blob[] } | { error: string }> {
  return queuePdf(
    { kind: 'pdf-thumbs', jobId: `pdft-${pdfToolCounter++}`, file, width, pages },
    (resolve) => ({ thumbs: (thumbs) => resolve({ thumbs }) }),
    onProgress,
  );
}

/** The words on some pages of a PDF and where they sit, for the annotator. */
export function pdfWords(
  file: File,
  pages: number[],
): Promise<{ words: Word[][] } | { error: string }> {
  return queuePdf(
    { kind: 'pdf-words', jobId: `pdft-${pdfToolCounter++}`, file, pages },
    (resolve) => ({ words: (words) => resolve({ words }) }),
  );
}

let ocrCounter = 0;

/**
 * Reads the text in photos, scans or PDFs. It waits its turn behind other PDF
 * work, and reports each page as it goes, so a long scan is never mistaken for
 * a stuck one.
 */
export function readText(
  request: OcrRequest,
  onProgress?: (progress: Progress) => void,
): Promise<{ result: OcrResult } | { error: string }> {
  return queuePdf(
    { kind: 'ocr', jobId: `ocr-${ocrCounter++}`, request },
    (resolve) => ({ ocr: (result) => resolve({ result }) }),
    onProgress,
  );
}

let imageCounter = 0;

/**
 * One image through one of the Images workspace's tools. A batch is a run of
 * these, one at a time on the shared line, so each row has its own outcome and
 * can be tried again by itself.
 */
export function editImage(
  request: ImageEditRequest,
): Promise<{ result: ImageEditResult } | { error: string; unreadable?: boolean }> {
  return queuePdf<{ result: ImageEditResult } | { error: string; unreadable: true }>(
    { kind: 'image-edit', jobId: `img-${imageCounter++}`, request },
    (resolve) => ({
      edited: (result) => resolve({ result }),
      error: (error, unreadable) =>
        resolve(unreadable ? { error, unreadable } : { error }),
    }),
  );
}

let documentCounter = 0;

/** The document editor's model, written as a Word file or a PDF in the worker. */
export function writeDocument(
  blocks: DocBlock[],
  title: string,
  to: 'docx' | 'pdf',
): Promise<{ result: ConversionResult } | { error: string }> {
  return queuePdf(
    { kind: 'write-document', jobId: `doc-${documentCounter++}`, blocks, title, to },
    (resolve) => ({ result: (result) => resolve({ result }) }),
  );
}
