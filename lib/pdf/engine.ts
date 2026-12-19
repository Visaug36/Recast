import { PDFDocument } from 'pdf-lib';
import type { OutputFile, ProgressFn, Warning } from '@/lib/registry/types';
import { fail, note, readArrayBuffer } from '@/lib/registry/shared';
import { readPdf } from '@/lib/registry/converters/_pdfread';
import { annotate } from './annotate';
import { diffLines } from './compare';
import { impose } from './impose';
import { compressImages, type JpegCodec } from './compress';
import { fillForm, hasXfa, listFields } from './forms';
import { rotationOf, visibleFrame } from './frame';
import { openPdf, pdfFile, savePdf, stem } from './load';
import { readMetadata, stripMetadata, writeMetadata } from './metadata';
import { assemblePages, carryWarnings, split, wholeDocuments } from './pages';
import { CROP_NOTE, crop, sign } from './place';
import { protect, unlock } from './protect';
import { pageSet } from './ranges';
import { redact, type Rasterizer } from './redact';
import type { Renderer } from './render';
import { stamp } from './stamp';
import type { PdfInfo, PdfToolRequest, PdfToolResult } from './types';

/**
 * What the tools need from the browser: pixels. Kept apart so the rest of the
 * toolkit runs, and is tested, without a canvas.
 */
export interface PdfDeps {
  codec: JpegCodec;
  render: (bytes: Uint8Array, name: string) => Promise<Renderer>;
  /** Encodes a drawn page; JPEG quality is ignored for PNG. */
  encode: (
    canvas: OffscreenCanvas,
    type: 'image/jpeg' | 'image/png',
    quality: number,
  ) => Promise<Uint8Array>;
  /** Redaction's page drawer; built from `render` when not given. */
  rasterizer?: (
    bytes: Uint8Array,
    name: string,
  ) => Promise<Rasterizer & { close?: () => Promise<void> }>;
}

const MAX_DPI = 600;

export async function inspect(file: File): Promise<PdfInfo> {
  const bytes = new Uint8Array(await readArrayBuffer(file));
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      ignoreEncryption: true,
    });
  } catch (cause) {
    fail(`Recast could not read ${file.name}. It may be damaged, or not a PDF.`, cause);
  }
  if (doc.isEncrypted) {
    // The page tree and the details are themselves encrypted: nothing more to
    // read until the password is removed.
    const empty = {
      title: '',
      author: '',
      subject: '',
      keywords: '',
      creator: '',
      producer: '',
      created: '',
      modified: '',
    };
    return { pages: [], encrypted: true, fields: [], xfa: false, metadata: empty };
  }
  const pages = doc.getPages().map((page) => {
    const frame = visibleFrame(page);
    return { width: frame.width, height: frame.height, rotation: rotationOf(page) };
  });
  return {
    pages,
    encrypted: false,
    fields: listFields(doc),
    xfa: hasXfa(doc),
    metadata: readMetadata(doc),
  };
}

/** One output, named after the file it came from. */
async function one(doc: PDFDocument, name: string, suffix: string): Promise<OutputFile> {
  return pdfFile(await savePdf(doc), `${stem(name)}-${suffix}.pdf`);
}

function defaultRasterizer(deps: PdfDeps) {
  return async (bytes: Uint8Array, name: string) => {
    const renderer = await deps.render(bytes, name);
    const scale = 200 / 72;
    const rasterize: Rasterizer = async (page, boxes) => {
      const canvas = await renderer.render(page, scale);
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#000000';
      for (const box of boxes) {
        context.fillRect(
          Math.floor(box.x * canvas.width),
          Math.floor(box.y * canvas.height),
          Math.ceil(box.w * canvas.width) + 1,
          Math.ceil(box.h * canvas.height) + 1,
        );
      }
      const jpeg = await deps.encode(canvas, 'image/jpeg', 0.88);
      canvas.width = 0;
      canvas.height = 0;
      return jpeg;
    };
    return Object.assign(rasterize, { close: () => renderer.close() });
  };
}

export async function runPdfTool(
  request: PdfToolRequest,
  deps: PdfDeps,
  onProgress?: ProgressFn,
): Promise<PdfToolResult> {
  switch (request.tool) {
    case 'organize':
    case 'merge': {
      if (request.files.length === 0) fail('Add a PDF first.');
      if (request.tool === 'merge' && request.files.length < 2) {
        fail('Add at least two PDFs to merge.');
      }
      const docs = [];
      for (const [i, file] of request.files.entries()) {
        onProgress?.({
          phase: 'reading',
          unit: 'page',
          done: i + 1,
          total: request.files.length,
        });
        docs.push(await openPdf(file));
      }
      const plan = request.tool === 'merge' ? wholeDocuments(docs) : request.plan;
      const out = await assemblePages(docs, plan);
      onProgress?.({ phase: 'writing' });
      const first = request.files[0]!.name;
      const filename =
        request.tool === 'merge'
          ? `${stem(first)}-merged.pdf`
          : `${stem(first)}-organized.pdf`;
      return {
        files: [pdfFile(await savePdf(out), filename)],
        warnings: carryWarnings(docs),
      };
    }
    case 'split': {
      const doc = await openPdf(request.file);
      const files = await split(doc, request.file.name, request.mode);
      return { files, warnings: carryWarnings([doc]) };
    }
    case 'compress': {
      const before = request.file.size;
      const doc = await openPdf(request.file);
      const { warnings } = await compressImages(
        doc,
        request.level,
        deps.codec,
        onProgress,
      );
      onProgress?.({ phase: 'writing' });
      const bytes = await savePdf(doc);
      if (bytes.length >= before) {
        return {
          files: [
            pdfFile(
              new Uint8Array(await readArrayBuffer(request.file)),
              request.file.name,
            ),
          ],
          warnings: [
            note(
              'This PDF is already about as small as Recast can make it, so it is unchanged. Try a stronger level if it has photos.',
            ),
          ],
          sizes: { before, after: before },
        };
      }
      return {
        files: [pdfFile(bytes, `${stem(request.file.name)}-compressed.pdf`)],
        warnings,
        sizes: { before, after: bytes.length },
      };
    }
    case 'images': {
      const dpi = Math.round(request.dpi);
      if (!(dpi >= 36 && dpi <= MAX_DPI))
        fail(`Choose a resolution from 36 to ${MAX_DPI} DPI.`);
      const bytes = new Uint8Array(await readArrayBuffer(request.file));
      const renderer = await deps.render(bytes, request.file.name);
      const pages = [...pageSet(request.pages, renderer.pageCount)].sort((a, b) => a - b);
      const type = request.format === 'png' ? 'image/png' : 'image/jpeg';
      const files: OutputFile[] = [];
      const warnings: Warning[] = [];
      try {
        for (const [i, index] of pages.entries()) {
          onProgress?.({
            phase: 'reading',
            unit: 'page',
            done: i + 1,
            total: pages.length,
          });
          const canvas = await renderer.render(index, dpi / 72);
          const size = await renderer.size(index);
          if (
            canvas.width < Math.floor((size.width * dpi) / 72) - 1 &&
            warnings.length === 0
          ) {
            warnings.push(
              note(
                'Some pages are very large, so they were drawn at a lower resolution to fit in memory.',
              ),
            );
          }
          const out = await deps.encode(canvas, type, 0.9);
          canvas.width = 0;
          canvas.height = 0;
          const digits = String(renderer.pageCount).length;
          files.push({
            blob: new Blob([out as BlobPart], { type }),
            filename: `${stem(request.file.name)}-page-${String(index + 1).padStart(digits, '0')}.${request.format}`,
          });
        }
      } finally {
        await renderer.close();
      }
      return { files, warnings };
    }
    case 'stamp': {
      const doc = await openPdf(request.file);
      await stamp(doc, request.settings);
      return { files: [await one(doc, request.file.name, 'stamped')], warnings: [] };
    }
    case 'crop': {
      const doc = await openPdf(request.file);
      crop(doc, request.box, request.pages);
      return {
        files: [await one(doc, request.file.name, 'cropped')],
        warnings: [CROP_NOTE],
      };
    }
    case 'sign': {
      const doc = await openPdf(request.file);
      const warnings = await sign(doc, request.signature, request.placements);
      return { files: [await one(doc, request.file.name, 'signed')], warnings };
    }
    case 'fill': {
      const doc = await openPdf(request.file);
      const warnings = fillForm(doc, request.values, request.flatten);
      return { files: [await one(doc, request.file.name, 'filled')], warnings };
    }
    case 'redact': {
      const bytes = new Uint8Array(await readArrayBuffer(request.file));
      const source = await openPdf(request.file);
      const make = deps.rasterizer ?? defaultRasterizer(deps);
      // Opened on the first page that needs it, after the boxes are checked.
      let rasterize: Awaited<ReturnType<typeof make>> | undefined;
      try {
        const { doc, warnings } = await redact(
          source,
          request.boxes,
          async (page, boxes) => {
            onProgress?.({
              phase: 'writing',
              unit: 'page',
              done: page + 1,
              total: source.getPageCount(),
            });
            rasterize ??= await make(bytes, request.file.name);
            return rasterize(page, boxes);
          },
        );
        return { files: [await one(doc, request.file.name, 'redacted')], warnings };
      } finally {
        await rasterize?.close?.();
      }
    }
    case 'metadata': {
      const doc = await openPdf(request.file);
      const warnings = request.strip
        ? stripMetadata(doc)
        : writeMetadata(doc, request.fields);
      const suffix = request.strip ? 'clean' : 'details';
      return { files: [await one(doc, request.file.name, suffix)], warnings };
    }
    case 'protect': {
      const bytes = new Uint8Array(await readArrayBuffer(request.file));
      const result = await protect(bytes, request.password, request.allow);
      return {
        files: [pdfFile(result.bytes, `${stem(request.file.name)}-protected.pdf`)],
        warnings: result.warnings,
      };
    }
    case 'unlock': {
      const bytes = new Uint8Array(await readArrayBuffer(request.file));
      const out = await unlock(bytes, request.password);
      return {
        files: [pdfFile(out, `${stem(request.file.name)}-unlocked.pdf`)],
        warnings: [],
      };
    }
    case 'annotate': {
      const doc = await openPdf(request.file);
      const { warnings } = await annotate(doc, request.marks, request.flatten);
      return { files: [await one(doc, request.file.name, 'annotated')], warnings };
    }
    case 'print': {
      const doc = await openPdf(request.file);
      const { doc: out, warnings: laid } = await impose(doc, request.layout);
      // Bookmarks do not survive a layout; filled fields are drawn in, but can
      // no longer be filled, which carryWarnings already says.
      const warnings = [...carryWarnings([doc]), ...laid];
      const suffix =
        request.layout.kind === 'folded' ? 'folded-sheet' : request.layout.kind;
      return {
        files: [pdfFile(await savePdf(out), `${stem(request.file.name)}-${suffix}.pdf`)],
        warnings,
      };
    }
    case 'compare': {
      const [a, b] = [await readPdf(request.a, onProgress), await readPdf(request.b)];
      const compare = diffLines(
        a.lines.map(({ text, page }) => ({ text, page })),
        b.lines.map(({ text, page }) => ({ text, page })),
      );
      const warnings: Warning[] = [
        note(
          'This compares the words on the pages. Changes to pictures, colours or layout are not shown.',
        ),
        ...a.warnings,
        ...b.warnings,
      ];
      return { files: [], warnings, compare };
    }
  }
}
