import { loadPdfjs } from '@/lib/registry/converters/_pdfread';
import { fail } from '@/lib/registry/shared';
import { lockedMessage } from './load';
import type { Word } from './types';
import { splitWords, type TextRun } from './words';

/**
 * Drawing PDF pages to pixels with pdf.js, inside Recast's worker.
 *
 * pdf.js is written for a page with a document; in a worker there is none, so
 * it is handed an OffscreenCanvas factory and a filter factory that does
 * nothing (the filters are for high-contrast display modes, not for export).
 * Fonts it cannot find in the file are read from Recast's own copy of the
 * standard fonts, beside this chunk, never from a CDN.
 */
class OffscreenCanvasFactory {
  create(width: number, height: number) {
    const canvas = this._createCanvas(width, height);
    return { canvas, context: canvas.getContext('2d')! };
  }
  reset(pair: { canvas: OffscreenCanvas }, width: number, height: number) {
    pair.canvas.width = width;
    pair.canvas.height = height;
  }
  destroy(pair: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (pair.canvas) {
      pair.canvas.width = 0;
      pair.canvas.height = 0;
    }
    pair.canvas = null;
    pair.context = null;
  }
  _createCanvas(width: number, height: number) {
    return new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
  }
}

class NoFilterFactory {
  addFilter() {
    return 'none';
  }
  addHCMFilter() {
    return 'none';
  }
  addAlphaFilter() {
    return 'none';
  }
  addLuminosityFilter() {
    return 'none';
  }
  addKnockoutFilter() {
    return 'none';
  }
  addHighlightHCMFilter() {
    return 'none';
  }
  addSelectionHCMFilter() {
    return 'none';
  }
  addSelectionFilter() {
    return 'none';
  }
  createSelectionStyle() {
    return '';
  }
  destroy() {}
}

/** The folder this chunk was served from, with a trailing slash. */
function here(): string {
  const url = import.meta.url;
  return url.slice(0, url.lastIndexOf('/') + 1);
}

/** Pixels are capped so a huge page at a high DPI cannot exhaust memory. */
export const MAX_RENDER_PIXELS = 40_000_000;

/**
 * iPhones and iPads refuse a canvas over 16,777,216 pixels (4096 × 4096): it
 * draws blank or throws. An A4 page at 600 DPI is about 35 million, so on
 * those devices pages are drawn just under that.
 */
export const IOS_CANVAS_PIXELS = 16_700_000;

export function renderPixelCap(
  nav: { userAgent: string; maxTouchPoints?: number } | undefined = globalThis.navigator,
): number {
  if (!nav) return MAX_RENDER_PIXELS;
  const ios =
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    // iPadOS says it is a Mac; a Mac with a touch screen is an iPad.
    (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1);
  return ios ? IOS_CANVAS_PIXELS : MAX_RENDER_PIXELS;
}

export interface Renderer {
  pageCount: number;
  /** Draws one page (0-based) at `scale` pixels per point. */
  render(index: number, scale: number): Promise<OffscreenCanvas>;
  /** The visible size of a page in points. */
  size(index: number): Promise<{ width: number; height: number }>;
  /** The page's own text, as a reader would select it. */
  text(index: number): Promise<string>;
  /** Each word on the page and the box it sits in, in the reader's frame. */
  words(index: number): Promise<Word[]>;
  close(): Promise<void>;
}

export async function openRenderer(bytes: Uint8Array, name: string): Promise<Renderer> {
  const pdfjs = await loadPdfjs();
  const base = here();
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    CanvasFactory: OffscreenCanvasFactory,
    FilterFactory: NoFilterFactory,
    standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
    wasmUrl: `${base}pdfjs/wasm/`,
    // pdf.js's own worker fetches the fonts and wasm with plain fetch. Left to
    // the default, the fetch would run here instead, through code that reads
    // `document.baseURI`, and a worker has no document: every standard font
    // would fail to load and text would be drawn with a stand-in, or not at all.
    useWorkerFetch: true,
    disableFontFace: true,
    isEvalSupported: false,
    isOffscreenCanvasSupported: true,
  } as Parameters<typeof pdfjs.getDocument>[0]);

  let doc;
  try {
    doc = await task.promise;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (/password/i.test(message)) fail(lockedMessage(name), cause);
    fail(`Recast could not read ${name}. It may be damaged, or not a PDF.`, cause);
  }

  return {
    pageCount: doc.numPages,
    async size(index) {
      const page = await doc.getPage(index + 1);
      const viewport = page.getViewport({ scale: 1 });
      return { width: viewport.width, height: viewport.height };
    },
    async text(index) {
      const page = await doc.getPage(index + 1);
      let content;
      try {
        content = await page.getTextContent();
      } finally {
        page.cleanup();
      }
      return content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
    },
    async words(index) {
      const page = await doc.getPage(index + 1);
      const viewport = page.getViewport({ scale: 1 });
      let content;
      try {
        content = await page.getTextContent();
      } finally {
        page.cleanup();
      }
      const runs: TextRun[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        // Where the run's baseline starts on the page as shown, and how big
        // and which way its letters are.
        const m = pdfjs.Util.transform(viewport.transform, item.transform);
        runs.push({
          text: item.str,
          x: m[4],
          y: m[5],
          size: Math.hypot(m[2], m[3]),
          angle: Math.atan2(m[1], m[0]),
          width: item.width,
        });
      }
      return splitWords(runs, viewport.width, viewport.height);
    },
    async render(index, scale) {
      const page = await doc.getPage(index + 1);
      let viewport = page.getViewport({ scale });
      const pixels = viewport.width * viewport.height;
      const cap = renderPixelCap();
      if (pixels > cap) {
        viewport = page.getViewport({
          scale: scale * Math.sqrt(cap / pixels),
        });
      }
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.floor(viewport.width)),
        Math.max(1, Math.floor(viewport.height)),
      );
      // A page with no background of its own is white on paper.
      try {
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          viewport,
          background: '#ffffff',
        } as Parameters<typeof page.render>[0]).promise;
      } finally {
        // A failed render still lets the page go.
        page.cleanup();
      }
      return canvas;
    },
    async close() {
      await task.destroy();
    },
  };
}
