import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUTTON, TOOL } from '@/components/pdf/ui';

/**
 * The shared secondary and tool buttons must not paint a fill of their own.
 *
 * A chosen option layers its own fill on top of these classes (a purple page
 * shape in Images to PDF, a pressed Bold in the document editor). Two
 * background utilities on one element leave the winner to stylesheet order,
 * and in v4's first stage a white fill won: white text on white, 1.03:1.
 */
describe('shared button classes', () => {
  const copies = ['components/images/ImagesToPdf.tsx', 'components/scan/Scanner.tsx'].map(
    (file) => readFileSync(join(process.cwd(), file), 'utf8'),
  );

  /** `const NAME =\n  '...';` from a component file. */
  const constant = (source: string, name: string) =>
    new RegExp(`const ${name} =\\s*'([^']+)'`).exec(source)?.[1] ?? '';

  it('leave the fill to whoever chooses one', () => {
    const all = [
      BUTTON,
      TOOL,
      ...copies.flatMap((s) => [constant(s, 'BUTTON'), constant(s, 'TOOL')]),
    ];
    expect(all.every((c) => c.length > 0)).toBe(true);
    for (const classes of all) expect(classes).not.toMatch(/(^|\s)(\S+:)?bg-/);
  });
});
