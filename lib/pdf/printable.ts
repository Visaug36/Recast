/**
 * Annotations painted into their pages, for the print layouts.
 *
 * pdf-lib's embedPage copies a page's content and resources but not its
 * /Annots, so highlights, ink, notes, stamps and filled form fields vanished
 * from every print layout, Recast's own marks included. Each visible,
 * printable annotation's normal appearance is drawn into the page content
 * here, as a printer would, before the page is embedded.
 */

import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  type PDFDocument,
  type PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from 'pdf-lib';

const HIDDEN = 1 << 1;
const PRINT = 1 << 2;

function numbers(array: PDFArray | undefined, length: number): number[] | null {
  if (!array || array.size() < length) return null;
  const out: number[] = [];
  for (let i = 0; i < length; i++) {
    const n = array.lookup(i);
    if (!(n instanceof PDFNumber)) return null;
    out.push(n.asNumber());
  }
  return out;
}

/** The appearance stream an annotation shows when not hovered or pressed. */
function normalAppearance(annot: PDFDict): PDFRef | null {
  const ap = annot.lookupMaybe(PDFName.of('AP'), PDFDict);
  if (!ap) return null;
  const raw = ap.get(PDFName.of('N'));
  if (raw instanceof PDFRef) {
    const target = annot.context.lookup(raw);
    if (target instanceof PDFStream || target instanceof PDFRawStream) return raw;
    if (!(target instanceof PDFDict)) return null;
    // A check box or radio button: one appearance per state, chosen by /AS.
    const state = annot.lookupMaybe(PDFName.of('AS'), PDFName);
    const chosen = state ? target.get(state) : undefined;
    return chosen instanceof PDFRef ? chosen : null;
  }
  if (raw instanceof PDFDict) {
    const state = annot.lookupMaybe(PDFName.of('AS'), PDFName);
    const chosen = state ? raw.get(state) : undefined;
    return chosen instanceof PDFRef ? chosen : null;
  }
  return null;
}

/**
 * The matrix that puts a form's bounding box, after its own /Matrix, onto
 * the annotation's rectangle (PDF 32000-1 §12.5.5).
 */
function placement(form: PDFDict, rect: number[]): number[] | null {
  const bbox = numbers(form.lookupMaybe(PDFName.of('BBox'), PDFArray), 4);
  if (!bbox) return null;
  const m = numbers(form.lookupMaybe(PDFName.of('Matrix'), PDFArray), 6) ?? [
    1, 0, 0, 1, 0, 0,
  ];
  const corners = [
    [bbox[0]!, bbox[1]!],
    [bbox[2]!, bbox[1]!],
    [bbox[0]!, bbox[3]!],
    [bbox[2]!, bbox[3]!],
  ].map(([x, y]) => [m[0]! * x! + m[2]! * y! + m[4]!, m[1]! * x! + m[3]! * y! + m[5]!]);
  const xs = corners.map((c) => c[0]!);
  const ys = corners.map((c) => c[1]!);
  const [bx0, bx1, by0, by1] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const [rx0, ry0, rx1, ry1] = [
    Math.min(rect[0]!, rect[2]!),
    Math.min(rect[1]!, rect[3]!),
    Math.max(rect[0]!, rect[2]!),
    Math.max(rect[1]!, rect[3]!),
  ];
  if (bx1 - bx0 <= 0 || by1 - by0 <= 0 || rx1 - rx0 <= 0 || ry1 - ry0 <= 0) return null;
  const sx = (rx1 - rx0) / (bx1 - bx0);
  const sy = (ry1 - ry0) / (by1 - by0);
  return [sx, 0, 0, sy, rx0 - bx0 * sx, ry0 - by0 * sy];
}

const fmt = (n: number) => (Math.abs(n) < 1e-9 ? '0' : Number(n.toFixed(5)).toString());

function paintPage(
  doc: PDFDocument,
  page: PDFPage,
  pageIndex: number,
): {
  painted: number;
  links: number;
} {
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots) return { painted: 0, links: 0 };
  const ops: string[] = [];
  const { Resources } = page.node.normalizedEntries();
  let xobjects = Resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
  let painted = 0;
  let links = 0;
  for (let i = 0; i < annots.size(); i++) {
    const annot = annots.lookup(i);
    if (!(annot instanceof PDFDict)) continue;
    const subtype = annot.lookupMaybe(PDFName.of('Subtype'), PDFName)?.asString();
    if (subtype === '/Popup') continue;
    if (subtype === '/Link') {
      links++;
      continue;
    }
    const flags = annot.lookupMaybe(PDFName.of('F'), PDFNumber)?.asNumber() ?? 0;
    // Hidden marks are never drawn; marks without the print flag are on screen
    // only, but Recast's sticky notes and most readers' highlights carry it.
    if (flags & HIDDEN || !(flags & PRINT)) continue;
    const ref = normalAppearance(annot);
    if (!ref) continue;
    const form = doc.context.lookup(ref);
    const dict =
      form instanceof PDFStream || form instanceof PDFRawStream ? form.dict : null;
    if (!dict) continue;
    const rect = numbers(annot.lookupMaybe(PDFName.of('Rect'), PDFArray), 4);
    const cm = rect ? placement(dict, rect) : null;
    if (!cm) continue;
    if (!xobjects) {
      xobjects = doc.context.obj({});
      Resources.set(PDFName.of('XObject'), xobjects);
    }
    const name = `RecastPrint${pageIndex}x${i}`;
    xobjects.set(PDFName.of(name), ref);
    ops.push(`q ${cm.map(fmt).join(' ')} cm /${name} Do Q`);
    painted++;
  }
  if (ops.length > 0) {
    // The page's own content is wrapped in q/Q first, so whatever state it
    // leaves behind cannot move the marks drawn after it.
    const start = doc.context.register(doc.context.flateStream('q'));
    const end = doc.context.register(doc.context.flateStream(`Q\n${ops.join('\n')}`));
    page.node.wrapContentStreams(start, end);
  }
  return { painted, links };
}

/** Paints every page's annotations into it. Returns how many, and the links lost. */
export function paintAnnotations(doc: PDFDocument): { painted: number; links: number } {
  let painted = 0;
  let links = 0;
  for (const [i, page] of doc.getPages().entries()) {
    const out = paintPage(doc, page, i);
    painted += out.painted;
    links += out.links;
  }
  return { painted, links };
}
