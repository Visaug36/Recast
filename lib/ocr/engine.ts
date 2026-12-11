import { stemOf } from '@/lib/images/assemble';
import { SNIFF_BYTES, sniffImage } from '@/lib/images/detect';
import { changed, fail, note, readArrayBuffer } from '@/lib/registry/shared';
import type { ProgressFn, Warning } from '@/lib/registry/types';
import { docxOf, searchablePdf, textOf, type ReadPage } from './build';
import { openReader, type CoreFactory } from './reader';
import {
  LOW_CONFIDENCE,
  type OcrRequest,
  type OcrResult,
  type PageConfidence,
} from './types';

/** A picture ready for Tesseract: upright, at a size it reads well. */
export interface Picture {
  bytes: Uint8Array;
  type: 'png' | 'jpeg';
  width: number;
  height: number;
}

/** A PDF opened to draw its pages, and to tell which already have text. */
export interface PagePictures {
  count: number;
  /** Draws page `index` (from 0) at about `dpi`, within the memory cap. */
  draw(index: number, dpi: number): Promise<Picture>;
  /** How many characters of text the page already has. */
  textLength(index: number): Promise<number>;
  close(): Promise<void>;
}

/**
 * What the reader needs from wherever it runs. In the browser these are the
 * worker's own canvas and fetch; in the tests, Node's.
 */
export interface OcrDeps {
  core: CoreFactory;
  /** The English model, uncompressed. `onBytes` hears the download. */
  model(onBytes?: (loaded: number, total: number) => void): Promise<Uint8Array>;
  /** A photo or scan, decoded and turned upright. */
  picture(file: File): Promise<Picture>;
  pages(bytes: Uint8Array, name: string): Promise<PagePictures>;
}

/** Scans are drawn at this resolution, Tesseract's own sweet spot. */
export const OCR_DPI = 300;

/** Below this many characters a page counts as having no text of its own. */
const HAS_TEXT = 20;

type Input =
  | { kind: 'image'; file: File; index: number }
  | { kind: 'pdf'; file: File; index: number; bytes: Uint8Array; pages: PagePictures };

/** Reads every picture and page, then writes the one document asked for. */
export async function runOcr(
  request: OcrRequest,
  deps: OcrDeps,
  onProgress?: ProgressFn,
): Promise<OcrResult> {
  if (request.files.length === 0) fail('Add a photo, a scan or a PDF first.');

  const inputs: Input[] = [];
  try {
    for (const [index, file] of request.files.entries()) {
      const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
      if (isPdf(head)) {
        const bytes = new Uint8Array(await readArrayBuffer(file));
        inputs.push({
          kind: 'pdf',
          file,
          index,
          bytes,
          pages: await deps.pages(bytes, file.name),
        });
      } else if (sniffImage(head)) {
        inputs.push({ kind: 'image', file, index });
      } else {
        fail(`${file.name} is not a picture or a PDF that Recast can read text from.`);
      }
    }

    const total = inputs.reduce((n, i) => n + (i.kind === 'pdf' ? i.pages.count : 1), 0);
    if (total === 0) fail('There are no pages to read.');

    onProgress?.({ phase: 'preparing' });
    const model = await deps.model((loaded, size) =>
      onProgress?.({ phase: 'preparing', done: loaded, total: size }),
    );

    let done = 0;
    const reader = await openReader(deps.core, model, (percent) =>
      onProgress?.({ phase: 'reading', unit: 'page', done: done + 1, total, percent }),
    );

    const read: ReadPage[] = [];
    const warnings: Warning[] = [];
    try {
      for (const input of inputs) {
        const count = input.kind === 'pdf' ? input.pages.count : 1;
        for (let page = 0; page < count; page += 1) {
          onProgress?.({
            phase: 'reading',
            unit: 'page',
            done: done + 1,
            total,
            percent: 0,
          });

          // A page that already has text keeps it in a searchable PDF: a second,
          // guessed layer on top of real text would only make search worse.
          if (
            input.kind === 'pdf' &&
            request.output === 'pdf' &&
            (await input.pages.textLength(page)) >= HAS_TEXT
          ) {
            read.push({ file: input.index, page, kept: true });
            done += 1;
            continue;
          }

          const picture =
            input.kind === 'pdf'
              ? await input.pages.draw(page, OCR_DPI)
              : await deps.picture(input.file);
          const ocr = reader.read(picture.bytes, picture.width, picture.height);
          read.push({
            file: input.index,
            page,
            ocr,
            // Only a photo is drawn into the PDF; a PDF's own page is kept.
            picture:
              input.kind === 'image' && request.output === 'pdf' ? picture : undefined,
          });
          done += 1;
        }
      }
    } finally {
      reader.close();
    }

    onProgress?.({ phase: 'writing' });

    const pages: PageConfidence[] = read.map((r) => ({
      file: r.file,
      page: r.page + 1,
      confidence: r.ocr ? Math.round(r.ocr.confidence) : 0,
      words: r.ocr ? wordCount(r) : 0,
      kept: r.kept || undefined,
    }));
    warnings.push(...confidenceWarnings(pages, inputs));

    const name = nameOf(request.files);
    const text = textOf(read);
    let file;
    if (request.output === 'txt') {
      file = {
        blob: new Blob([text], { type: 'text/plain;charset=utf-8' }),
        filename: `${name}.txt`,
      };
    } else if (request.output === 'docx') {
      file = {
        blob: new Blob([await docxOf(read, name)], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
        filename: `${name}.docx`,
      };
    } else {
      const sources = new Map(
        inputs.flatMap((i) => (i.kind === 'pdf' ? [[i.index, i.bytes] as const] : [])),
      );
      file = {
        blob: new Blob([(await searchablePdf(read, sources, name)) as BlobPart], {
          type: 'application/pdf',
        }),
        filename: `${name}.pdf`,
      };
    }

    const counted = pages.filter((p) => !p.kept && p.words > 0);
    const words = counted.reduce((n, p) => n + p.words, 0);
    const confidence =
      words === 0
        ? undefined
        : Math.round(counted.reduce((n, p) => n + p.confidence * p.words, 0) / words);

    return { files: [file], warnings, text, confidence, pages };
  } finally {
    for (const input of inputs) if (input.kind === 'pdf') await input.pages.close();
  }
}

function isPdf(head: Uint8Array): boolean {
  return String.fromCharCode(...head.subarray(0, 5)) === '%PDF-';
}

function wordCount(page: ReadPage): number {
  return (page.ocr?.paragraphs ?? []).reduce(
    (n, p) => n + p.lines.reduce((m, l) => m + l.words.length, 0),
    0,
  );
}

/** `notes.jpg` → `notes-text`; several files together are `scans-text`. */
function nameOf(files: readonly File[]): string {
  return `${files.length === 1 ? stemOf(files[0]!.name) : 'scans'}-text`;
}

/** Where a page came from, in words a person can find it by. */
function where(page: PageConfidence, inputs: readonly Input[]): string {
  const input = inputs.find((i) => i.index === page.file)!;
  if (input.kind === 'image')
    return inputs.length === 1 ? 'the picture' : input.file.name;
  return inputs.length === 1
    ? `page ${page.page}`
    : `page ${page.page} of ${input.file.name}`;
}

/** One warning per kind of trouble, naming the pages it applies to. */
function confidenceWarnings(
  pages: PageConfidence[],
  inputs: readonly Input[],
): Warning[] {
  const warnings: Warning[] = [];
  const empty = pages.filter((p) => !p.kept && p.words === 0);
  const low = pages.filter(
    (p) => !p.kept && p.words > 0 && p.confidence < LOW_CONFIDENCE,
  );
  const kept = pages.filter((p) => p.kept);
  const list = (ps: PageConfidence[]) => ps.map((p) => where(p, inputs)).join(', ');

  if (empty.length > 0) {
    warnings.push(
      note(
        `No text was found on ${list(empty)}. A sharper, brighter photo usually helps.`,
      ),
    );
  }
  if (low.length > 0) {
    warnings.push(
      changed(
        `The reader was unsure of the text on ${list(low)}, so some words may be wrong. Check them against the original.`,
      ),
    );
  }
  if (kept.length > 0) {
    warnings.push(
      note(
        `${capital(list(kept))} already had text you can select, so ${kept.length === 1 ? 'it was' : 'they were'} left as ${kept.length === 1 ? 'it was' : 'they were'}.`,
      ),
    );
  }
  return warnings;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
