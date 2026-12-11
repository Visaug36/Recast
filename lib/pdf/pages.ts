import { PDFArray, PDFDict, PDFDocument, PDFName, degrees } from 'pdf-lib';
import type { OutputFile, Warning } from '@/lib/registry/types';
import { fail, lost } from '@/lib/registry/shared';
import { rotationOf } from './frame';
import { pdfFile, savePdf, stem } from './load';
import { parseRanges, rangeLabel } from './ranges';
import type { PagePlan, SplitMode } from './types';

/**
 * Builds a new document from pages of others.
 *
 * Pages from one source are copied in as few `copyPages` calls as possible,
 * because each call copies the fonts and images a page uses afresh: copying a
 * hundred pages one at a time would store the same font a hundred times. A page
 * used twice needs a second call, since one copy cannot sit in two places.
 */
export async function assemblePages(
  sources: readonly PDFDocument[],
  plan: readonly PagePlan[],
): Promise<PDFDocument> {
  if (plan.length === 0) fail('There are no pages left to save.');
  const out = await PDFDocument.create({ updateMetadata: false });

  // For each source, the rounds of pages to copy: round 0 holds every page used
  // at least once, round 1 every page used at least twice, and so on.
  const rounds = sources.map(() => [] as number[][]);
  const seen = sources.map(() => new Map<number, number>());
  for (const item of plan) {
    if (item.kind !== 'page') continue;
    const count = seen[item.file]!.get(item.page) ?? 0;
    seen[item.file]!.set(item.page, count + 1);
    (rounds[item.file]![count] ??= []).push(item.page);
  }

  const copies = await Promise.all(
    sources.map(async (doc, file) => {
      const byRound = [];
      for (const pages of rounds[file]!) {
        const copied = await out.copyPages(doc, pages);
        byRound.push(new Map(pages.map((p, i) => [p, copied[i]!])));
      }
      return byRound;
    }),
  );

  const used = sources.map(() => new Map<number, number>());
  for (const item of plan) {
    if (item.kind === 'blank') {
      out.addPage([item.width, item.height]);
      continue;
    }
    const round = used[item.file]!.get(item.page) ?? 0;
    used[item.file]!.set(item.page, round + 1);
    const page = copies[item.file]![round]!.get(item.page)!;
    if (item.rotate !== 0) {
      page.setRotation(degrees((rotationOf(page) + item.rotate) % 360));
    }
    out.addPage(page);
  }
  return out;
}

/** What copying pages into a new document leaves behind, said once. */
export function carryWarnings(sources: readonly PDFDocument[]): Warning[] {
  const warnings: Warning[] = [];
  const outline = sources.some((doc) => doc.catalog.has(PDFName.of('Outlines')));
  const fields = sources.some((doc) => {
    const form = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
    const list = form?.lookupMaybe(PDFName.of('Fields'), PDFArray);
    return (list?.size() ?? 0) > 0;
  });
  if (outline) {
    warnings.push(
      lost('The bookmarks (the outline in the side panel) were not carried over.'),
    );
  }
  if (fields) {
    warnings.push(
      lost(
        'Form fields still show what was typed in them, but can no longer be filled in. Fill the form first, then rearrange its pages.',
      ),
    );
  }
  return warnings;
}

export function wholeDocuments(sources: readonly PDFDocument[]): PagePlan[] {
  return sources.flatMap((doc, file) =>
    doc
      .getPageIndices()
      .map((page) => ({ kind: 'page', file, page, rotate: 0 }) as const),
  );
}

/** The groups of pages Split writes, each one a file of its own. */
export function splitGroups(mode: SplitMode, pageCount: number): number[][] {
  const all = Array.from({ length: pageCount }, (_, i) => i);
  switch (mode.kind) {
    case 'each':
      return all.map((p) => [p]);
    case 'every': {
      const n = Math.floor(mode.n);
      if (!(n >= 1)) fail('Choose how many pages go in each file: 1 or more.');
      const groups: number[][] = [];
      for (let i = 0; i < pageCount; i += n) groups.push(all.slice(i, i + n));
      return groups;
    }
    case 'ranges':
      return parseRanges(mode.ranges, pageCount);
  }
}

export async function split(
  doc: PDFDocument,
  name: string,
  mode: SplitMode,
): Promise<OutputFile[]> {
  const groups = splitGroups(mode, doc.getPageCount());
  const base = stem(name);
  const files: OutputFile[] = [];
  for (const pages of groups) {
    const out = await assemblePages(
      [doc],
      pages.map((page) => ({ kind: 'page', file: 0, page, rotate: 0 })),
    );
    const label = pages.length === 1 ? 'page' : 'pages';
    files.push(pdfFile(await savePdf(out), `${base}-${label}-${rangeLabel(pages)}.pdf`));
  }
  return files;
}
