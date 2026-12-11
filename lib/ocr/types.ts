import type { OutputFile, Warning } from '@/lib/registry/types';

/** What the reader hands back: plain text, a searchable PDF, or a Word file. */
export type OcrOutput = 'txt' | 'pdf' | 'docx';

/** A rectangle in the pixels of the picture that was read, from its top left. */
export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  box: PixelBox;
  /** 0 to 100, as Tesseract reports it. */
  confidence: number;
}

export interface OcrLine {
  words: OcrWord[];
  /** Where the line sits: its box, and the line its letters stand on. */
  box?: PixelBox;
  baseline?: PixelBox;
}

export interface OcrParagraph {
  lines: OcrLine[];
}

/** Everything read from one picture. */
export interface OcrPage {
  /** The size of the picture that was read, in pixels. */
  width: number;
  height: number;
  /** Tesseract's own text, with its line breaks. */
  text: string;
  paragraphs: OcrParagraph[];
  /** Tesseract's mean word confidence, 0 to 100; 0 when nothing was found. */
  confidence: number;
}

/** One file to read: photos and scans, or a PDF whose pages are scans. */
export interface OcrRequest {
  files: File[];
  output: OcrOutput;
}

/** How sure the reader was about one page, for the result panel. */
export interface PageConfidence {
  /** Which file, counted from 0, and which page of it, counted from 1. */
  file: number;
  page: number;
  confidence: number;
  words: number;
  /** True when the page already had text and was left as it was. */
  kept?: boolean;
}

export interface OcrResult {
  files: OutputFile[];
  warnings: Warning[];
  /** Every page's text, so it can be shown and edited before saving. */
  text: string;
  /** Weighted by words over every page that was read; undefined when none was. */
  confidence: number | undefined;
  pages: PageConfidence[];
}

/** Below this, the result carries a warning to check the text against the page. */
export const LOW_CONFIDENCE = 70;

/**
 * What the first reading fetches from Recast's own origin, in whole megabytes:
 * the SIMD build of the engine (its script and .wasm) and the gzipped English
 * model. A test sums the real files, so this cannot drift from what ships.
 */
export const OCR_DOWNLOAD_MB = 6;
