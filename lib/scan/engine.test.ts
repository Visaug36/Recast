import { describe, expect, it } from 'vitest';
import { scanFilename } from './engine';

describe('scanFilename', () => {
  it('names the PDF after the day, in local time', () => {
    expect(scanFilename(new Date(2026, 11, 11, 23, 59))).toBe('scan-2026-12-11.pdf');
    expect(scanFilename(new Date(2027, 0, 5))).toBe('scan-2027-01-05.pdf');
  });
});
