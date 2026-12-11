import { describe, expect, it } from 'vitest';
import { MAX_PAGE_PT, PAGE_PT, PT_PER_MM, layoutPage, within } from './layout';
import { DEFAULT_SETTINGS, type PdfSettings } from './types';

const a4 = (over: Partial<PdfSettings> = {}): PdfSettings => ({
  ...DEFAULT_SETTINGS,
  ...over,
});

describe('laying out a page', () => {
  it('turns A4 to suit the picture when orientation is automatic', () => {
    expect(layoutPage(400, 300, a4()).page).toEqual([PAGE_PT.a4[1], PAGE_PT.a4[0]]);
    expect(layoutPage(300, 400, a4()).page).toEqual([...PAGE_PT.a4]);
  });

  it('obeys a fixed orientation even when the picture disagrees', () => {
    expect(layoutPage(400, 300, a4({ orientation: 'portrait' })).page).toEqual([
      ...PAGE_PT.a4,
    ]);
    expect(
      layoutPage(300, 400, a4({ size: 'letter', orientation: 'landscape' })).page,
    ).toEqual([792, 612]);
  });

  it('fits inside the margins and centres what is left', () => {
    const { page, box } = layoutPage(
      400,
      300,
      a4({ margin: 10, orientation: 'portrait' }),
    );
    const m = 10 * PT_PER_MM;
    expect(box.width).toBeCloseTo(page[0] - 2 * m, 6);
    expect(box.width / box.height).toBeCloseTo(400 / 300, 6);
    expect(box.x).toBeCloseTo(m, 6);
    expect(box.y + box.height / 2).toBeCloseTo(page[1] / 2, 6);
  });

  it('fills the box on cover and says what is cut', () => {
    const { page, box, crop } = layoutPage(
      400,
      300,
      a4({ fit: 'cover', orientation: 'portrait', margin: 0 }),
    );
    expect(box).toEqual({ x: 0, y: 0, width: page[0], height: page[1] });
    expect(crop).toBeDefined();
    // The kept part has the box's shape.
    expect((crop!.w * 400) / (crop!.h * 300)).toBeCloseTo(page[0] / page[1], 6);
    expect(crop!.x + crop!.w / 2).toBeCloseTo(0.5, 6);
  });

  it('makes the page the picture on fit, at a CSS inch', () => {
    const { page, box } = layoutPage(800, 600, a4({ size: 'fit', margin: 0 }));
    expect(page).toEqual([600, 450]);
    expect(box).toEqual({ x: 0, y: 0, width: 600, height: 450 });
  });

  it('keeps a huge picture inside the largest page a reader must open', () => {
    const { page } = layoutPage(40_000, 10_000, a4({ size: 'fit', margin: 0 }));
    expect(Math.max(...page)).toBeLessThanOrEqual(MAX_PAGE_PT + 1e-6);
    expect(page[0] / page[1]).toBeCloseTo(4, 6);
  });

  it('combines a cover cut with the crop already made', () => {
    expect(
      within({ x: 0.5, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0.25, w: 0.5, h: 0.5 }),
    ).toEqual({
      x: 0.75,
      y: 0.25,
      w: 0.25,
      h: 0.5,
    });
  });
});
