import type { OutputFile, Warning } from '@/lib/registry/types';

/** A quarter turn, clockwise, as PDF counts page rotation. */
export type Rotation = 0 | 90 | 180 | 270;

/**
 * One page of the document a tool writes: a page of one of the files that came
 * in, turned by `rotate` on top of whatever turn it already had, or a blank page.
 */
export type PagePlan =
  | { kind: 'page'; file: number; page: number; rotate: Rotation }
  | { kind: 'blank'; width: number; height: number };

export type SplitMode =
  { kind: 'ranges'; ranges: string } | { kind: 'every'; n: number } | { kind: 'each' };

export type CompressLevel = 'light' | 'balanced' | 'strong';

/**
 * A rectangle on a page as the reader sees it: fractions of the visible page,
 * measured from its top left, whatever the page's rotation or crop box.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A point on a page as the reader sees it, in fractions from the top left. */
export interface Point {
  x: number;
  y: number;
}

/**
 * One mark of the annotator, on one page counted from 0, in the reader's
 * frame. Colours are `#rrggbb`; sizes and widths are in points.
 */
export type Mark =
  | {
      kind: 'highlight' | 'underline' | 'strike';
      page: number;
      color: string;
      /** One box per line of text covered. */
      quads: Box[];
      /** The words covered, kept with the mark so a reader can list them. */
      text?: string;
    }
  | { kind: 'ink'; page: number; color: string; width: number; paths: Point[][] }
  | { kind: 'text'; page: number; color: string; size: number; box: Box; text: string }
  | { kind: 'note'; page: number; color: string; at: Point; text: string }
  | { kind: 'image'; page: number; box: Box; image: Blob };

/** A word on a page, where it sits in the reader's frame. */
export interface Word extends Box {
  text: string;
}

export type PrintPaper = 'a4' | 'a3' | 'a5' | 'letter' | 'tabloid';

/** Which way a duplex printer turns the sheet for its second side. */
export type Flip = 'short' | 'long';

/** One of the study print layouts. */
export type PrintLayout =
  | { kind: 'handouts'; perPage: 2 | 3 | 4 | 6 | 9; lines: boolean; paper: PrintPaper }
  | {
      kind: 'n-up';
      perSheet: 2 | 4 | 6 | 8 | 9 | 16;
      paper: PrintPaper;
      orientation: 'auto' | 'portrait' | 'landscape';
      order: 'rows' | 'columns';
      borders: boolean;
    }
  | { kind: 'booklet'; paper: PrintPaper; flip: Flip }
  | { kind: 'folded'; paper: PrintPaper; flip: Flip };

/** A box on one page, counted from 0. */
export interface PageBox extends Box {
  page: number;
}

export type Corner =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type Align = 'left' | 'center' | 'right';

export type NumberStyle = 'n' | 'n-of-total' | 'page-n';

export interface StampSettings {
  numbers?: { position: Corner; style: NumberStyle; start: number };
  /** `{page}` and `{total}` are replaced on each page. */
  header?: { text: string; align: Align };
  footer?: { text: string; align: Align };
  watermark?:
    | { kind: 'text'; text: string; opacity: number; size: number; diagonal: boolean }
    | { kind: 'image'; image: Blob; opacity: number; scale: number };
  /** Which pages, as a range like `2-5`; empty for every page. */
  pages: string;
}

export interface MetaFields {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  /** ISO dates, or empty when the PDF does not say. */
  created: string;
  modified: string;
}

export type FieldKind =
  'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'button' | 'signature';

export interface FormField {
  name: string;
  kind: FieldKind;
  value: string | boolean;
  options?: string[];
  readOnly: boolean;
  multiline?: boolean;
}

export interface PageSize {
  /** The visible page, in points, after its rotation is applied. */
  width: number;
  height: number;
  rotation: Rotation;
}

/** What Recast can tell about a PDF before a tool runs on it. */
export interface PdfInfo {
  pages: PageSize[];
  /** True when the PDF needs a password, or has one restricting it. */
  encrypted: boolean;
  fields: FormField[];
  /** True when the form also carries an XFA version. */
  xfa: boolean;
  metadata: MetaFields;
}

export interface Permissions {
  print: boolean;
  copy: boolean;
  edit: boolean;
}

export type PdfToolRequest =
  | { tool: 'organize'; files: File[]; plan: PagePlan[] }
  | { tool: 'merge'; files: File[] }
  | { tool: 'split'; file: File; mode: SplitMode }
  | { tool: 'compress'; file: File; level: CompressLevel }
  | { tool: 'images'; file: File; format: 'jpg' | 'png'; dpi: number; pages: string }
  | { tool: 'stamp'; file: File; settings: StampSettings }
  | { tool: 'crop'; file: File; box: Box; pages: string }
  | { tool: 'sign'; file: File; signature: Blob; placements: PageBox[] }
  | {
      tool: 'fill';
      file: File;
      values: Record<string, string | boolean>;
      flatten: boolean;
    }
  | { tool: 'redact'; file: File; boxes: PageBox[] }
  | { tool: 'metadata'; file: File; fields: MetaFields; strip: boolean }
  | { tool: 'protect'; file: File; password: string; allow: Permissions }
  | { tool: 'unlock'; file: File; password: string }
  | { tool: 'compare'; a: File; b: File }
  | { tool: 'annotate'; file: File; marks: Mark[]; flatten: boolean }
  | { tool: 'print'; file: File; layout: PrintLayout };

export type PdfToolName = PdfToolRequest['tool'];

/** One run of lines that is the same in both PDFs, or only in one. */
export interface DiffChunk {
  kind: 'same' | 'removed' | 'added';
  lines: { text: string; page: number }[];
}

export interface CompareResult {
  chunks: DiffChunk[];
  removed: number;
  added: number;
  /** Lines of text read from each file. */
  linesA: number;
  linesB: number;
}

export interface PdfToolResult {
  files: OutputFile[];
  warnings: Warning[];
  /** Compress: the file's size before and after, in bytes. */
  sizes?: { before: number; after: number };
  compare?: CompareResult;
}
