import { describe, expect, it } from 'vitest';
import { FORMATS, allRoutes } from '@/lib/registry';
import {
  READ_TEXT,
  WORKSPACES,
  allTools,
  pairsFrom,
  pairsInto,
  sharedTools,
  summary,
  IMAGE_TOOLS,
  imageTool,
  imageToolSlug,
  workspace,
  workspaceOf,
} from './workspaces';

describe('the workspaces', () => {
  it('give every registry format exactly one home', () => {
    for (const format of FORMATS) {
      const owners = WORKSPACES.filter((w) => w.formats.includes(format));
      expect(
        owners.map((w) => w.id),
        format,
      ).toHaveLength(1);
    }
    expect(WORKSPACES.flatMap((w) => w.formats).sort()).toEqual([...FORMATS].sort());
  });

  it('are the ten the briefs name, each with its own accent', () => {
    expect(WORKSPACES.map((w) => w.id).sort()).toEqual(
      [
        'data',
        'ebooks',
        'images',
        'opendocument',
        'pdf',
        'powerpoint',
        'qr',
        'media',
        'text',
        'word',
      ].sort(),
    );
    for (const w of WORKSPACES) {
      expect(w.accent.text).toBe(`text-accent-${w.id}`);
      expect(w.accent.border).toBe(`border-accent-${w.id}`);
    }
  });

  it('offer only pairs the registry declares, and every one of them', () => {
    const offered = WORKSPACES.flatMap(pairsFrom).map((p) => `${p.from}>${p.to}`);
    const declared = allRoutes().map((r) => `${r.from}>${r.to}`);
    expect(offered.sort()).toEqual(declared.sort());
  });

  it('list pairs coming in from other workspaces separately', () => {
    const word = workspace('word')!;
    expect(pairsInto(word).every((p) => !word.formats.includes(p.from))).toBe(true);
    expect(pairsInto(word).some((p) => p.to === 'docx')).toBe(true);
  });

  it('give the Images workspace its tools and no conversions', () => {
    const images = workspace('images')!;
    expect(pairsFrom(images)).toEqual([]);
    expect(images.tools.map((t) => t.href)).toEqual([
      '/w/images/to-pdf/',
      '/w/images/scan/',
      '/w/images/convert/',
      '/w/images/resize/',
      '/w/images/compress/',
      '/w/images/crop/',
      '/w/images/rotate/',
      '/w/images/read-text/',
    ]);
    expect(summary(images)).toBe('Images to PDF, Scan to PDF, Convert images and 5 more');
  });

  it('find each image tool by its slug, and nothing else', () => {
    for (const tool of IMAGE_TOOLS) {
      expect(tool.href).toBe(`/w/images/${imageToolSlug(tool)}/`);
      expect(imageTool(imageToolSlug(tool))).toBe(tool);
    }
    expect(imageTool('to-pdf')).toBeUndefined();
    expect(imageTool('nope')).toBeUndefined();
  });

  it('list Read text in both the PDF and Images workspaces, and count it once', () => {
    expect(workspace('pdf')!.tools.at(-1)).toBe(READ_TEXT);
    expect(workspace('images')!.tools).toContain(READ_TEXT);
    expect(sharedTools()).toEqual([READ_TEXT]);
    const ids = allTools().map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('describe a workspace by what it converts to', () => {
    expect(summary(workspaceOf('docx'))).toMatch(/^To /);
    const pdf = workspaceOf('pdf');
    expect(summary(pdf)).toMatch(new RegExp(`, plus ${pdf.tools.length} tools$`));
    expect(workspace('nope')).toBeUndefined();
  });
});
