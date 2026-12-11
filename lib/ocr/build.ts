import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { visibleFrame } from '@/lib/pdf/frame';
import type { Picture } from './engine';
import type { OcrPage } from './types';

/** One page as read: its text, or a note that it was kept as it was. */
export interface ReadPage {
  /** Which file, counted from 0, and which page of it, counted from 0. */
  file: number;
  page: number;
  ocr?: OcrPage;
  /** The photo itself, kept only when it has to be drawn into a PDF. */
  picture?: Picture;
  /** The page already had text and was not read. */
  kept?: boolean;
}

/** Every page's text, a blank line between pages. */
export function textOf(pages: readonly ReadPage[]): string {
  return pages
    .map((p) => p.ocr?.text ?? '')
    .filter((t) => t !== '')
    .join('\n\n');
}

/**
 * A Word file: one paragraph for each paragraph Tesseract found, and a page
 * break where a new page or picture starts.
 */
export async function docxOf(
  pages: readonly ReadPage[],
  title: string,
): Promise<ArrayBuffer> {
  const { Document, Packer, Paragraph, TextRun } = await import('docx');
  const children = [];
  for (const page of pages) {
    const paragraphs = page.ocr?.paragraphs ?? [];
    for (const [i, paragraph] of paragraphs.entries()) {
      const text = paragraph.lines
        .map((line) => line.words.map((w) => w.text).join(' '))
        .join(' ');
      children.push(
        new Paragraph({
          children: [new TextRun(text)],
          pageBreakBefore: i === 0 && children.length > 0,
        }),
      );
    }
  }
  if (children.length === 0) children.push(new Paragraph({ children: [] }));
  const doc = new Document({ title, sections: [{ children }] });
  return Packer.toArrayBuffer(doc);
}

/** The long side of a photo's page, in points: the long side of A4. */
const PHOTO_PAGE_PT = 842;

/**
 * A PDF that looks exactly like the pages that came in, with the text laid
 * invisibly over each word, so it can be searched, selected and copied.
 *
 * A PDF's own pages are copied as they are, so nothing in them is redrawn or
 * lost; a photo becomes a page of its own. The text is drawn in render mode 3,
 * which a reader never paints but search and copy still find.
 */
export async function searchablePdf(
  pages: readonly ReadPage[],
  sources: ReadonlyMap<number, Uint8Array>,
  title: string,
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  out.setTitle(title);
  out.setProducer('Recast');
  out.setCreator('Recast');
  const font = await out.embedFont(StandardFonts.Helvetica);
  const charset = new Set(font.getCharacterSet());

  let i = 0;
  while (i < pages.length) {
    const first = pages[i]!;
    if (first.picture) {
      const { picture, ocr } = first;
      const image =
        picture.type === 'png'
          ? await out.embedPng(picture.bytes)
          : await out.embedJpg(picture.bytes);
      const scale = PHOTO_PAGE_PT / Math.max(picture.width, picture.height);
      const width = picture.width * scale;
      const height = picture.height * scale;
      const page = out.addPage([width, height]);
      page.drawImage(image, { x: 0, y: 0, width, height });
      if (ocr) addTextLayer(page, ocr, font, charset);
      i += 1;
      continue;
    }

    // A run of pages from the same PDF is copied in one go, so the fonts and
    // pictures they share are written once rather than once per page.
    let end = i;
    while (
      end < pages.length &&
      !pages[end]!.picture &&
      pages[end]!.file === first.file
    ) {
      end += 1;
    }
    const run = pages.slice(i, end);
    const source = await PDFDocument.load(sources.get(first.file)!, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const copied = await out.copyPages(
      source,
      run.map((p) => p.page),
    );
    copied.forEach((page, k) => {
      out.addPage(page);
      const ocr = run[k]!.ocr;
      if (ocr) addTextLayer(page, ocr, font, charset);
    });
    i = end;
  }

  return out.save({ useObjectStreams: true });
}

/** Half a degree, in radians: a line this close to level is set level. */
const LEVEL = Math.PI / 360;

/** How tall a capital or an ascender is in Helvetica, as a share of its size. */
const ASCENT = 0.72;

/**
 * Lays each word over its place on the page, invisibly.
 *
 * Every word on a line stands on that line's baseline, at one size, so a
 * reader that sorts text by height reads the line in order; a word set on its
 * own box would sit lower when it has a descender, and "quick" would be read
 * after "brown". Each word is squeezed or stretched to its own width, so a
 * selection covers the word it selects.
 */
export function addTextLayer(
  page: PDFPage,
  ocr: OcrPage,
  font: PDFFont,
  charset: ReadonlySet<number>,
): void {
  const frame = visibleFrame(page);
  const sx = frame.width / ocr.width;
  const sy = frame.height / ocr.height;

  const key = page.node.newFontDictionary(font.name, font.ref);
  const ops = [
    pushGraphicsState(),
    beginText(),
    setTextRenderingMode(TextRenderingMode.Invisible),
  ];
  let any = false;

  for (const paragraph of ocr.paragraphs) {
    for (const line of paragraph.lines) {
      const placed = line.words.flatMap((word) => {
        const text = encodable(word.text, charset);
        return text ? [{ word, text }] : [];
      });
      if (placed.length === 0) continue;

      const top = line.box?.y0 ?? Math.min(...placed.map((p) => p.word.box.y0));
      const base = line.baseline ?? {
        x0: placed[0]!.word.box.x0,
        x1: placed.at(-1)!.word.box.x1,
        y0: Math.max(...placed.map((p) => p.word.box.y1)),
        y1: Math.max(...placed.map((p) => p.word.box.y1)),
      };
      const run = Math.max(1, base.x1 - base.x0);
      // The line's slope in the upright page, where y runs up. A line within
      // half a degree of level is set level, every word at exactly the same
      // height, so tools that group text by height keep it as one line.
      let slope = Math.atan2(-(base.y1 - base.y0) * sy, run * sx);
      if (Math.abs(slope) < LEVEL) slope = 0;
      const baselineAt =
        slope === 0
          ? () => (base.y0 + base.y1) / 2
          : (x: number) => base.y0 + ((base.y1 - base.y0) * (x - base.x0)) / run;
      const turn = (frame.angle * Math.PI) / 180 + slope;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const size = Math.max(1, ((baselineAt(base.x0) - top) * sy) / ASCENT);

      for (const [n, { word, text }] of placed.entries()) {
        // A real space after every word but the last on a line, so copied
        // text and search see words, and the word and its space together
        // reach the next word, the way Tesseract's own PDF writer does it.
        const next = placed[n + 1]?.word.box.x0;
        const last = next === undefined || next <= word.box.x1;
        const shown = last ? text : `${text} `;
        const width = ((last ? word.box.x1 : next) - word.box.x0) * sx;
        if (width <= 0) continue;
        const natural = font.widthOfTextAtSize(shown, size);
        const at = frame.toPage(
          word.box.x0 * sx,
          frame.height - baselineAt(word.box.x0) * sy,
        );
        ops.push(
          setFontAndSize(key, size),
          setCharacterSqueeze(natural > 0 ? (100 * width) / natural : 100),
          setTextMatrix(cos, sin, -sin, cos, at.x, at.y),
          showText(font.encodeText(shown)),
        );
        any = true;
      }
    }
  }

  if (!any) return;
  ops.push(endText(), popGraphicsState());
  page.pushOperators(...ops);
}

/**
 * The word in characters the standard font can carry. The text is invisible,
 * so a stand-in only matters to search: curly quotes and dashes are in the
 * font's own set, and anything else outside it is dropped rather than failing
 * the whole page.
 */
function encodable(text: string, charset: ReadonlySet<number>): string {
  let out = '';
  for (const char of text.normalize('NFC')) {
    if (charset.has(char.codePointAt(0)!)) out += char;
  }
  return out;
}
