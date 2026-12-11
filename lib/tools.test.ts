import { describe, expect, it } from 'vitest';
import { allRoutes } from '@/lib/registry';
import { paletteItems, search } from './tools';

describe('the tool palette', () => {
  const items = paletteItems();

  it('lists every workspace, the images tool and every declared pair, once each', () => {
    expect(items.filter((i) => i.hint === 'Workspace')).toHaveLength(8);
    expect(items.find((i) => i.id === 'images-to-pdf')?.href).toBe('/w/images/to-pdf/');
    expect(
      items.filter(
        (i) => i.id.includes('-') && !i.id.startsWith('ws-') && i.id !== 'images-to-pdf',
      ),
    ).toHaveLength(allRoutes().length);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('only ever links inside the site', () => {
    for (const item of items) expect(item.href).toMatch(/^\/w\/[a-z]+\//);
  });

  it('finds a pair by its words in any order, or by extension', () => {
    expect(search(items, 'pdf word').map((i) => i.id)).toContain('docx-pdf');
    expect(search(items, '.heic').map((i) => i.id)).toEqual(['images-to-pdf']);
    expect(search(items, '')).toHaveLength(items.length);
    expect(search(items, 'nothing like this')).toEqual([]);
  });
});
