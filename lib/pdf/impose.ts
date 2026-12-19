import {
  degrees,
  type PDFDocument,
  type PDFEmbeddedPage,
  type PDFPage,
  PDFDocument as Doc,
  rgb,
  StandardFonts,
} from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { fail, note } from '@/lib/registry/shared';
import { rotationOf } from './frame';
import { bookletOrder } from './order';
import { paintAnnotations } from './printable';
import type { PrintLayout, PrintPaper } from './types';

export { bookletOrder };

/**
 * Print layouts for studying: handouts with room for notes, several pages to
 * a sheet, booklets, and the folded sheet (tarheyyi).
 *
 * Every layout is arithmetic on two things, which page goes where and how big
 * it is drawn, so both are written as plain functions and tested on their own
 * before any PDF is made. Pages are drawn as they are shown, so a page stored
 * sideways comes out upright, and each keeps its shape: nothing is stretched.
 */

/** Paper sizes in points, portrait. */
export const PAPER: Record<PrintPaper, [number, number]> = {
  a4: [595.28, 841.89],
  a3: [841.89, 1190.55],
  a5: [419.53, 595.28],
  letter: [612, 792],
  tabloid: [792, 1224],
};

const MARGIN = 28;
const GAP = 10;

export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A grid of `cols` by `rows` cells inside an area, filled row by row or column by column. */
export function grid(
  area: Cell,
  cols: number,
  rows: number,
  order: 'rows' | 'columns' = 'rows',
  gap = GAP,
): Cell[] {
  const w = (area.w - gap * (cols - 1)) / cols;
  const h = (area.h - gap * (rows - 1)) / rows;
  const cells: Cell[] = [];
  for (let i = 0; i < cols * rows; i++) {
    const col = order === 'rows' ? i % cols : Math.floor(i / rows);
    const row = order === 'rows' ? Math.floor(i / cols) : i % rows;
    // PDF counts up from the bottom; the first row is the top one.
    cells.push({
      x: area.x + col * (w + gap),
      y: area.y + area.h - (row + 1) * h - row * gap,
      w,
      h,
    });
  }
  return cells;
}

/** How a page of `pw` by `ph` fits a cell: the scale and where its corner goes. */
export function fit(cell: Cell, pw: number, ph: number) {
  const scale = Math.min(cell.w / pw, cell.h / ph);
  const w = pw * scale;
  const h = ph * scale;
  return { scale, x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
}

/** Columns and rows for `n` pages on a page of the given shape, biggest pages first. */
export function bestGrid(
  n: number,
  areaW: number,
  areaH: number,
  pw: number,
  ph: number,
) {
  let best = { cols: 1, rows: n, scale: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const scale = Math.min(
      (areaW - GAP * (cols - 1)) / cols / pw,
      (areaH - GAP * (rows - 1)) / rows / ph,
    );
    if (scale > best.scale + 1e-9) best = { cols, rows, scale };
  }
  return best;
}

/** The grid each handout count uses, with and without lines for notes. */
export function handoutGrid(
  perPage: number,
  lines: boolean,
): { cols: number; rows: number } {
  switch (perPage) {
    case 2:
      return { cols: 1, rows: 2 };
    case 3:
      return { cols: 1, rows: 3 };
    case 4:
      return lines ? { cols: 1, rows: 4 } : { cols: 2, rows: 2 };
    case 6:
      return { cols: 2, rows: 3 };
    case 9:
      return { cols: 3, rows: 3 };
    default:
      fail('Handouts come 2, 3, 4, 6 or 9 to a page.');
  }
}

/** Grids for pages per sheet, for portrait sheets; landscape swaps them. */
const NUP: Record<number, [number, number]> = {
  2: [1, 2],
  4: [2, 2],
  6: [2, 3],
  8: [2, 4],
  9: [3, 3],
  16: [4, 4],
};

interface Source {
  page: PDFEmbeddedPage;
  /** As shown: after its rotation. */
  width: number;
  height: number;
  rotation: number;
}

/** Draws a source page upright into a cell, as large as it fits. */
function place(target: PDFPage, source: Source, cell: Cell, border = false) {
  const f = fit(cell, source.width, source.height);
  const s = f.scale;
  const { width: ew, height: eh } = source.page;
  // A page shown turned is drawn turned back, so it reads upright.
  const turn = source.rotation;
  const offset =
    turn === 90
      ? { x: 0, y: ew * s }
      : turn === 180
        ? { x: ew * s, y: eh * s }
        : turn === 270
          ? { x: eh * s, y: 0 }
          : { x: 0, y: 0 };
  target.drawPage(source.page, {
    x: f.x + offset.x,
    y: f.y + offset.y,
    xScale: s,
    yScale: s,
    rotate: degrees(-turn),
  });
  if (border) {
    target.drawRectangle({
      x: f.x,
      y: f.y,
      width: f.w,
      height: f.h,
      borderColor: rgb(0.55, 0.55, 0.55),
      borderWidth: 0.6,
    });
  }
  return f;
}

async function sources(src: PDFDocument, out: PDFDocument): Promise<Source[]> {
  const pages = src.getPages();
  const embedded = await out.embedPages(
    pages,
    pages.map((page) => {
      const crop = page.getCropBox();
      return {
        left: crop.x,
        bottom: crop.y,
        right: crop.x + crop.width,
        top: crop.y + crop.height,
      };
    }),
  );
  return pages.map((page, i) => {
    const rotation = rotationOf(page);
    const e = embedded[i]!;
    const sideways = rotation === 90 || rotation === 270;
    return {
      page: e,
      rotation,
      width: sideways ? e.height : e.width,
      height: sideways ? e.width : e.height,
    };
  });
}

function sheetSize(paper: PrintPaper, landscape: boolean): [number, number] {
  const [w, h] = PAPER[paper];
  return landscape ? [h, w] : [w, h];
}

/** Lines to write notes on, about as far apart as ruled paper. */
function ruleLines(page: PDFPage, area: Cell) {
  const spacing = 18;
  const count = Math.floor((area.h - 4) / spacing);
  const top = area.y + area.h;
  for (let i = 1; i <= count; i++) {
    const y = top - i * spacing;
    page.drawLine({
      start: { x: area.x, y },
      end: { x: area.x + area.w, y },
      thickness: 0.5,
      color: rgb(0.7, 0.7, 0.7),
    });
  }
}

/** Two halves of a landscape sheet, left then right. */
function halves(width: number, height: number): [Cell, Cell] {
  const half = width / 2;
  const inner = MARGIN / 2;
  return [
    { x: MARGIN, y: MARGIN, w: half - MARGIN - inner, h: height - 2 * MARGIN },
    { x: half + inner, y: MARGIN, w: half - MARGIN - inner, h: height - 2 * MARGIN },
  ];
}

/**
 * The two-sided sheets of a booklet, given what goes on each half of each
 * side. A back is turned upside down for a printer that flips on the long
 * edge, so it still reads the right way up once the sheet is turned over.
 */
function sheets(
  out: PDFDocument,
  sides: ((page: PDFPage, cell: Cell) => void)[][],
  paper: PrintPaper,
  flip: 'short' | 'long',
  fold: boolean,
) {
  const [width, height] = sheetSize(paper, true);
  sides.forEach((halvesOf, i) => {
    const page = out.addPage([width, height]);
    const back = i % 2 === 1;
    const cells = halves(width, height);
    for (const [j, draw] of halvesOf.entries()) draw(page, cells[j]!);
    if (fold) {
      // A faint fold line down the middle, dashed, where the sheet is folded.
      page.drawLine({
        start: { x: width / 2, y: 6 },
        end: { x: width / 2, y: height - 6 },
        thickness: 0.3,
        color: rgb(0.8, 0.8, 0.8),
        dashArray: [3, 4],
      });
    }
    if (back && flip === 'long') page.setRotation(degrees(180));
  });
}

export interface ImposeOutcome {
  doc: PDFDocument;
  warnings: Warning[];
}

export async function impose(
  src: PDFDocument,
  layout: PrintLayout,
): Promise<ImposeOutcome> {
  const count = src.getPageCount();
  if (count === 0) fail('This PDF has no pages to lay out.');
  const out = await Doc.create();
  // Marks and filled fields are drawn into their pages first: an embedded page
  // carries its content, not its annotations.
  const { links } = paintAnnotations(src);
  const pages = await sources(src, out);
  const warnings: Warning[] = [];
  if (links > 0)
    warnings.push(
      note(
        'Links are not clickable in a print layout; the pages are drawn as they look.',
      ),
    );

  switch (layout.kind) {
    case 'handouts': {
      const { cols, rows } = handoutGrid(layout.perPage, layout.lines);
      const [width, height] = sheetSize(layout.paper, false);
      const font = await out.embedFont(StandardFonts.Helvetica);
      const area = {
        x: MARGIN,
        y: MARGIN + 14,
        w: width - 2 * MARGIN,
        h: height - 2 * MARGIN - 14,
      };
      const sheetsNeeded = Math.ceil(count / layout.perPage);
      for (let s = 0; s < sheetsNeeded; s++) {
        const page = out.addPage([width, height]);
        const cells = grid(area, cols, rows, 'rows', 14);
        for (const [i, cell] of cells.entries()) {
          const source = pages[s * layout.perPage + i];
          if (!source) break;
          if (layout.lines) {
            const slide = { ...cell, w: cell.w * 0.55 };
            const placed = place(page, source, slide, true);
            ruleLines(page, {
              x: cell.x + cell.w * 0.55 + 10,
              y: placed.y,
              w: cell.w * 0.45 - 10,
              h: placed.h,
            });
          } else {
            place(page, source, cell, true);
          }
        }
        const label = `${s + 1} of ${sheetsNeeded}`;
        page.drawText(label, {
          x: width - MARGIN - font.widthOfTextAtSize(label, 8),
          y: MARGIN - 4,
          size: 8,
          font,
          color: rgb(0.45, 0.45, 0.45),
        });
      }
      break;
    }
    case 'n-up': {
      const [c0, r0] =
        NUP[layout.perSheet] ?? fail('Choose 2, 4, 6, 8, 9 or 16 pages to a sheet.');
      const first = pages[0]!;
      // Auto turns the sheet whichever way draws the pages bigger.
      const options = [false, true].map((landscape) => {
        const [w, h] = sheetSize(layout.paper, landscape);
        const [cols, rows] = landscape ? [r0, c0] : [c0, r0];
        const cell = grid(
          { x: MARGIN, y: MARGIN, w: w - 2 * MARGIN, h: h - 2 * MARGIN },
          cols,
          rows,
        )[0]!;
        return {
          landscape,
          cols,
          rows,
          scale: fit(cell, first.width, first.height).scale,
        };
      });
      const chosen =
        layout.orientation === 'portrait'
          ? options[0]!
          : layout.orientation === 'landscape'
            ? options[1]!
            : options[0]!.scale >= options[1]!.scale - 1e-6
              ? options[0]!
              : options[1]!;
      const [width, height] = sheetSize(layout.paper, chosen.landscape);
      const area = {
        x: MARGIN,
        y: MARGIN,
        w: width - 2 * MARGIN,
        h: height - 2 * MARGIN,
      };
      for (let s = 0; s < Math.ceil(count / layout.perSheet); s++) {
        const page = out.addPage([width, height]);
        const cells = grid(area, chosen.cols, chosen.rows, layout.order);
        for (const [i, cell] of cells.entries()) {
          const source = pages[s * layout.perSheet + i];
          if (source) place(page, source, cell, layout.borders);
        }
      }
      break;
    }
    case 'booklet': {
      if (count < 2) fail('A booklet needs at least two pages.');
      const order = bookletOrder(count);
      const draw = (index: number | null) => (page: PDFPage, cell: Cell) => {
        if (index !== null) place(page, pages[index]!, cell);
      };
      sheets(
        out,
        order.map((side) => side.map(draw)),
        layout.paper,
        layout.flip,
        false,
      );
      const blanks = order.flat().filter((i) => i === null).length;
      if (blanks > 0) {
        warnings.push(
          note(
            `A booklet takes pages in fours, so ${blanks === 1 ? 'one blank page was' : `${blanks} blank pages were`} added at the end.`,
          ),
        );
      }
      break;
    }
    case 'folded': {
      // Four sides; with more than four pages each side holds a share of
      // them, in a grid, still in reading order.
      const perSide = Math.ceil(count / 4);
      const side = (n: number) => (page: PDFPage, cell: Cell) => {
        const chunk = pages.slice(n * perSide, (n + 1) * perSide);
        if (chunk.length === 0) return;
        const first = chunk[0]!;
        const { cols, rows } = bestGrid(
          perSide,
          cell.w,
          cell.h,
          first.width,
          first.height,
        );
        const cells = grid(cell, cols, rows, 'rows', 6);
        chunk.forEach((source, i) => place(page, source, cells[i]!, perSide > 1));
      };
      // Outside: the back on the left, the front on the right. Inside: left, then right.
      sheets(
        out,
        [
          [side(3), side(0)],
          [side(1), side(2)],
        ],
        layout.paper,
        layout.flip,
        true,
      );
      if (perSide > 1) {
        warnings.push(
          note(
            `${count} pages on four sides means ${perSide} pages to a side, drawn smaller. Fewer pages, or a bigger sheet, prints them larger.`,
          ),
        );
      }
      break;
    }
  }
  return { doc: out, warnings };
}
