import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORMATS } from '@/lib/registry';
import { OPEN_PATH, SHARE_ACTION, fileTypes, webManifest } from './manifest';

describe('the web app manifest', () => {
  for (const base of ['', '/Recast']) {
    it(`keeps every address inside the app at base "${base}"`, () => {
      const m = webManifest(base) as Record<string, unknown> &
        ReturnType<typeof webManifest>;
      expect(m.start_url).toBe(`${base}/`);
      expect(m.scope).toBe(`${base}/`);
      expect(m.id).toBe(`${base}/`);
      expect(m.share_target?.action).toBe(`${base}${SHARE_ACTION}`);
      const handlers = m.file_handlers as { action: string }[];
      expect(handlers[0]!.action).toBe(`${base}${OPEN_PATH}`);
      for (const icon of m.icons ?? [])
        expect(icon.src.startsWith(`${base}/`)).toBe(true);
    });
  }

  it('points only at icons that exist, with one a launcher may crop', () => {
    const m = webManifest('');
    for (const icon of m.icons ?? []) {
      expect(existsSync(join(process.cwd(), 'public', icon.src))).toBe(true);
    }
    expect(m.icons?.some((i) => i.purpose === 'maskable')).toBe(true);
    expect(m.icons?.some((i) => i.sizes === '192x192')).toBe(true);
    expect(m.icons?.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
  });

  it('opens and accepts every document format Recast reads, and photos', () => {
    const extensions = Object.values(fileTypes()).flat();
    for (const format of FORMATS) expect(extensions).toContain(`.${format}`);
    for (const ext of ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic'])
      expect(extensions).toContain(ext);
    const accepted = webManifest('').share_target?.params.files;
    const list = (Array.isArray(accepted) ? accepted[0] : accepted)?.accept ?? [];
    expect(list).toContain('application/pdf');
    expect(list).toContain('.docx');
  });

  it('gives every type an extension that starts with a dot', () => {
    for (const [mime, exts] of Object.entries(fileTypes())) {
      expect(mime).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/);
      expect(exts.length).toBeGreaterThan(0);
      for (const ext of exts) expect(ext).toMatch(/^\.[a-z0-9]+$/);
    }
  });

  it('offers four tools on a long press of the icon, each a real page', () => {
    const m = webManifest('/Recast');
    expect(m.shortcuts?.map((s) => s.name)).toEqual([
      'Images to PDF',
      'Scan to PDF',
      'Merge PDFs',
      'Read text (OCR)',
    ]);
    for (const s of m.shortcuts ?? []) {
      expect(s.url.startsWith('/Recast/w/')).toBe(true);
      expect(s.url.endsWith('/')).toBe(true);
    }
  });
});
