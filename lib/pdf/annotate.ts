import {
  type PDFDocument,
  type PDFFont,
  type PDFPage,
  PDFDict,
  PDFHexString,
  PDFName,
  type PDFRef,
  PDFString,
  StandardFonts,
} from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { fail, note } from '@/lib/registry/shared';
import { imageKind } from './draw';
import { visibleFrame, type VisibleFrame } from './frame';
import type { Box, Mark, Point } from './types';

/**
 * Writing marks into a PDF as real annotations.
 *
 * Every mark becomes the annotation the PDF standard has for it (Highlight,
 * Underline, StrikeOut, Ink, FreeText, Text for a sticky note, Stamp for a
 * picture) and carries its own appearance stream. A reader that draws
 * annotations itself and one that only paints appearances then show the same
 * thing, and Acrobat, Preview, Chrome and pdf.js can all select, move or
 * delete them afterwards.
 *
 * Marks arrive in the reader's frame: fractions of the visible page from its
 * top left, whatever the page's crop box and rotation. Each appearance is
 * drawn in the page's own coordinates, with a bounding box equal to the
 * annotation's rectangle, so the form maps onto the page one to one.
 *
 * With `flatten`, the same appearances are painted into the page content
 * instead, and no annotation is left to remove. Sticky notes are always kept
 * as notes, because a note's point is the text you open.
 */

const n = (value: number) => Number(value.toFixed(3));

/** `#ff8800` → `1 0.533 0`. */
export function rgbOf(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return [0, 0, 0];
  const v = parseInt(match[1]!, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map(n) as [
    number,
    number,
    number,
  ];
}

/** A point of the reader's page, as a point of the PDF page. */
function toPage(frame: VisibleFrame, p: Point) {
  return frame.toPage(p.x * frame.width, (1 - p.y) * frame.height);
}

/** The four corners of a box, upper left, upper right, lower left, lower right. */
function corners(frame: VisibleFrame, box: Box) {
  return [
    toPage(frame, { x: box.x, y: box.y }),
    toPage(frame, { x: box.x + box.w, y: box.y }),
    toPage(frame, { x: box.x, y: box.y + box.h }),
    toPage(frame, { x: box.x + box.w, y: box.y + box.h }),
  ];
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function bounds(points: { x: number; y: number }[], pad = 0): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    x0: Math.min(...xs) - pad,
    y0: Math.min(...ys) - pad,
    x1: Math.max(...xs) + pad,
    y1: Math.max(...ys) + pad,
  };
}

/**
 * The matrix that draws upright for the reader: origin at a point of the page,
 * turned by the frame's angle, counterclockwise as PDF counts it.
 */
function upright(frame: VisibleFrame, origin: { x: number; y: number }): string {
  const a = (frame.angle * Math.PI) / 180;
  const c = n(Math.cos(a));
  const s = n(Math.sin(a));
  return `${c} ${s} ${n(-s)} ${c} ${n(origin.x)} ${n(origin.y)} cm`;
}

/** Splits text into lines that fit `width` points, breaking at spaces. */
export function wrapText(
  text: string,
  width: number,
  measure: (line: string) => number,
): string[] {
  const out: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    const words = paragraph.split(/ +/);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || measure(candidate) <= width) {
        line = candidate;
        continue;
      }
      out.push(line);
      line = word;
    }
    out.push(line);
  }
  return out;
}

interface Built {
  subtype: string;
  rect: Rect;
  content: string;
  resources?: Record<string, unknown>;
  /** Extra entries for the annotation dictionary. */
  extra: Record<string, unknown>;
}

function quadPoints(frame: VisibleFrame, boxes: Box[]): number[] {
  return boxes.flatMap((box) => corners(frame, box).flatMap((p) => [n(p.x), n(p.y)]));
}

function textMarkup(frame: VisibleFrame, mark: Extract<Mark, { quads: Box[] }>): Built {
  if (mark.quads.length === 0) fail('A highlight needs some text or an area to cover.');
  const [r, g, b] = rgbOf(mark.color);
  const ops: string[] = [];
  const subtype =
    mark.kind === 'highlight'
      ? 'Highlight'
      : mark.kind === 'underline'
        ? 'Underline'
        : 'StrikeOut';
  const all: { x: number; y: number }[] = [];
  for (const box of mark.quads) {
    const [ul, ur, ll, lr] = corners(frame, box);
    all.push(ul!, ur!, ll!, lr!);
    if (mark.kind === 'highlight') {
      ops.push(
        `${n(ul!.x)} ${n(ul!.y)} m ${n(ur!.x)} ${n(ur!.y)} l ${n(lr!.x)} ${n(lr!.y)} l ${n(ll!.x)} ${n(ll!.y)} l h f`,
      );
      continue;
    }
    // A line along the box, at the bottom or through the middle, as thick as
    // a fourteenth of the line's height.
    const height = box.h * frame.height;
    const width = Math.max(0.5, height / 14);
    const at = mark.kind === 'underline' ? 0.93 : 0.55;
    const a = toPage(frame, { x: box.x, y: box.y + box.h * at });
    const z = toPage(frame, { x: box.x + box.w, y: box.y + box.h * at });
    ops.push(`${n(width)} w ${n(a.x)} ${n(a.y)} m ${n(z.x)} ${n(z.y)} l S`);
  }
  const head =
    mark.kind === 'highlight' ? `/GS0 gs ${r} ${g} ${b} rg` : `${r} ${g} ${b} RG 0 J`;
  return {
    subtype,
    rect: bounds(all, 1),
    content: `q ${head} ${ops.join(' ')} Q`,
    resources:
      mark.kind === 'highlight'
        ? { ExtGState: { GS0: { Type: 'ExtGState', BM: 'Multiply', ca: 0.45 } } }
        : undefined,
    extra: {
      QuadPoints: quadPoints(frame, mark.quads),
      C: [r, g, b],
      ...(mark.text ? { Contents: PDFHexString.fromText(mark.text) } : {}),
    },
  };
}

function ink(frame: VisibleFrame, mark: Extract<Mark, { kind: 'ink' }>): Built {
  const strokes = mark.paths.filter((path) => path.length > 0);
  if (strokes.length === 0) fail('Draw something with the pen first.');
  const [r, g, b] = rgbOf(mark.color);
  const width = Math.min(48, Math.max(0.25, mark.width));
  const pagePaths = strokes.map((path) => path.map((p) => toPage(frame, p)));
  const ops = pagePaths.map((path) => {
    const [first, ...rest] = path;
    // A single tap is a dot: a zero-length line with round caps draws one.
    const tail = rest.length > 0 ? rest : [first!];
    return `${n(first!.x)} ${n(first!.y)} m ${tail.map((p) => `${n(p.x)} ${n(p.y)} l`).join(' ')} S`;
  });
  return {
    subtype: 'Ink',
    rect: bounds(pagePaths.flat(), width / 2 + 1),
    content: `q ${r} ${g} ${b} RG ${n(width)} w 1 J 1 j ${ops.join(' ')} Q`,
    extra: {
      InkList: pagePaths.map((path) => path.flatMap((p) => [n(p.x), n(p.y)])),
      C: [r, g, b],
      BS: { Type: 'Border', W: n(width), S: 'S' },
    },
  };
}

/** What every reader can show without the file embedding a font. */
function winAnsi(font: PDFFont, text: string): boolean {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

function freeText(
  frame: VisibleFrame,
  mark: Extract<Mark, { kind: 'text' }>,
  font: PDFFont,
  fontName: string,
): Built {
  // A tab is not a letter the built-in font has; it is four spaces, not a
  // refusal about Western European letters.
  const text = mark.text.replace(/\t/g, '    ').replace(/\s+$/, '');
  if (!text.trim()) fail('Type something in the text box first.');
  if (!winAnsi(font, text.replace(/\n/g, ' '))) {
    fail(
      'A text box uses letters the built-in PDF font cannot draw. For now text boxes take Western European letters, numbers and punctuation only; a sticky note takes any language.',
    );
  }
  const size = Math.min(72, Math.max(6, mark.size));
  const [r, g, b] = rgbOf(mark.color);
  const width = mark.box.w * frame.width;
  const height = mark.box.h * frame.height;
  const lines = wrapText(text, Math.max(size, width - 4), (line) =>
    font.widthOfTextAtSize(line, size),
  );
  const leading = size * 1.2;
  const origin = toPage(frame, { x: mark.box.x, y: mark.box.y + mark.box.h });
  const body = lines
    .map((line, i) => {
      const y = height - 2 - size * 0.9 - i * leading;
      return `BT /${fontName} ${n(size)} Tf ${r} ${g} ${b} rg 2 ${n(y)} Td ${font.encodeText(line).toString()} Tj ET`;
    })
    .join(' ');
  const all = corners(frame, mark.box);
  return {
    subtype: 'FreeText',
    rect: bounds(all),
    // Clipped to the box, as a reader would clip what does not fit.
    content: `q ${upright(frame, origin)} 0 0 ${n(width)} ${n(height)} re W n ${body} Q`,
    resources: { Font: { [fontName]: font.ref } },
    extra: {
      Contents: PDFHexString.fromText(text),
      DA: PDFString.of(`/${fontName} ${n(size)} Tf ${r} ${g} ${b} rg`),
      Rotate: frame.angle,
    },
  };
}

/** The sticky note's icon: a folded square with three lines, 20 points across. */
const NOTE_SIZE = 20;

function stickyNote(frame: VisibleFrame, mark: Extract<Mark, { kind: 'note' }>): Built {
  if (!mark.text.trim()) fail('Write something in the sticky note first.');
  const [r, g, b] = rgbOf(mark.color);
  const s = NOTE_SIZE;
  // The note's top left is where it was placed.
  const fx = (s / frame.width) * 1;
  const fy = (s / frame.height) * 1;
  const box = { x: mark.at.x, y: mark.at.y, w: fx, h: fy };
  const origin = toPage(frame, { x: box.x, y: box.y + box.h });
  const icon = [
    `${r} ${g} ${b} rg 0.25 0.25 0.25 RG 0.75 w`,
    `0.5 0.5 m ${s - 6} 0.5 l ${s - 0.5} 6 l ${s - 0.5} ${s - 0.5} l 0.5 ${s - 0.5} l h B`,
    `${s - 6} 0.5 m ${s - 6} 6 l ${s - 0.5} 6 l S`,
    `1 w 4 ${s - 6} m ${s - 4} ${s - 6} l 4 ${s - 10} m ${s - 4} ${s - 10} l 4 ${s - 14} m ${s - 9} ${s - 14} l S`,
  ].join(' ');
  return {
    subtype: 'Text',
    rect: bounds(corners(frame, box)),
    content: `q ${upright(frame, origin)} ${icon} Q`,
    extra: {
      Contents: PDFHexString.fromText(mark.text),
      Name: 'Comment',
      Open: false,
      C: [r, g, b],
    },
  };
}

async function picture(
  doc: PDFDocument,
  frame: VisibleFrame,
  mark: Extract<Mark, { kind: 'image' }>,
): Promise<Built> {
  const bytes = new Uint8Array(await mark.image.arrayBuffer());
  const kind = imageKind(bytes);
  if (!kind) fail('A picture stamp must be a PNG or a JPEG.');
  const image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const width = mark.box.w * frame.width;
  const height = mark.box.h * frame.height;
  const origin = toPage(frame, { x: mark.box.x, y: mark.box.y + mark.box.h });
  return {
    subtype: 'Stamp',
    rect: bounds(corners(frame, mark.box)),
    content: `q ${upright(frame, origin)} ${n(width)} 0 0 ${n(height)} 0 0 cm /Im0 Do Q`,
    resources: { XObject: { Im0: image.ref } },
    extra: { Name: 'Image' },
  };
}

/** Adds the font a FreeText's `/DA` names to the form's resources. */
function shareFont(doc: PDFDocument, name: string, font: PDFFont) {
  const context = doc.context;
  let acro = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!acro) {
    acro = context.obj({ Fields: [] });
    doc.catalog.set(PDFName.of('AcroForm'), context.register(acro));
  }
  let dr = acro.lookupMaybe(PDFName.of('DR'), PDFDict);
  if (!dr) {
    dr = context.obj({});
    acro.set(PDFName.of('DR'), dr);
  }
  let fonts = dr.lookupMaybe(PDFName.of('Font'), PDFDict);
  if (!fonts) {
    fonts = context.obj({});
    dr.set(PDFName.of('Font'), fonts);
  }
  if (!fonts.has(PDFName.of(name))) fonts.set(PDFName.of(name), font.ref);
}

function addAnnot(page: PDFPage, ref: PDFRef) {
  const existing = page.node.Annots();
  if (existing) existing.push(ref);
  else page.node.set(PDFName.of('Annots'), page.doc.context.obj([ref]));
}

/** Paints an appearance into the page itself, on top of what is there. */
function paint(doc: PDFDocument, page: PDFPage, form: PDFRef, index: number) {
  const name = `RecastMark${index}`;
  const { Resources } = page.node.normalizedEntries();
  let xobjects = Resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xobjects) {
    xobjects = doc.context.obj({});
    Resources.set(PDFName.of('XObject'), xobjects);
  }
  xobjects.set(PDFName.of(name), form);
  // Wrapped in q/Q so whatever state the page left behind cannot move it.
  const stream = doc.context.flateStream(`q /${name} Do Q`);
  page.node.addContentStream(doc.context.register(stream));
}

export interface AnnotateOutcome {
  added: number;
  painted: number;
  warnings: Warning[];
}

/**
 * Writes the marks into the document. Pages are counted from 0, and a mark on
 * a page that does not exist is refused rather than dropped.
 */
export async function annotate(
  doc: PDFDocument,
  marks: readonly Mark[],
  flatten = false,
): Promise<AnnotateOutcome> {
  if (marks.length === 0) fail('Add a mark to the PDF first.');
  const pages = doc.getPages();
  // Embedded only when a text box needs it, so marks alone add no unused font.
  const font = marks.some((m) => m.kind === 'text')
    ? await doc.embedFont(StandardFonts.Helvetica)
    : (null as unknown as PDFFont);
  const fontName = 'Helv';
  const now = PDFString.fromDate(new Date());
  let added = 0;
  let painted = 0;

  for (const [index, mark] of marks.entries()) {
    const page = pages[mark.page];
    if (!page) fail(`There is no page ${mark.page + 1} for a mark.`);
    const frame = visibleFrame(page);
    let built: Built;
    switch (mark.kind) {
      case 'highlight':
      case 'underline':
      case 'strike':
        built = textMarkup(frame, mark);
        break;
      case 'ink':
        built = ink(frame, mark);
        break;
      case 'text':
        built = freeText(frame, mark, font, fontName);
        shareFont(doc, fontName, font);
        break;
      case 'note':
        built = stickyNote(frame, mark);
        break;
      case 'image':
        built = await picture(doc, frame, mark);
        break;
    }
    const { rect } = built;
    const bbox = [n(rect.x0), n(rect.y0), n(rect.x1), n(rect.y1)];
    const form = doc.context.register(
      doc.context.flateStream(built.content, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: bbox,
        Resources: (built.resources ?? {}) as never,
      }),
    );

    if (flatten && mark.kind !== 'note') {
      paint(doc, page, form, index);
      painted += 1;
      continue;
    }

    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: built.subtype,
      Rect: bbox,
      P: page.ref,
      F: 4,
      M: now,
      NM: PDFString.of(`recast-${Date.now().toString(36)}-${index}`),
      T: PDFHexString.fromText('Recast'),
      AP: { N: form },
      ...built.extra,
    });
    addAnnot(page, doc.context.register(annot));
    added += 1;
  }

  const warnings: Warning[] = [];
  if (painted > 0) {
    warnings.push(
      note(
        'The marks are part of the pages now, so no reader can move or remove them. Keep the original if you may want to change them.',
      ),
    );
  }
  return { added, painted, warnings };
}
