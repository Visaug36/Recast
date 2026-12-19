import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { totals } from '@/lib/registry/matrix';
import { WORKSPACES, allTools } from '@/lib/workspaces';
import MatrixPage from './page';

describe('the matrix page', () => {
  it('states counts taken from the registry', () => {
    render(<MatrixPage />);
    const { formats, pairs, refused } = totals();
    expect(document.body).toHaveTextContent(`${formats} formats and ${pairs} pairs`);
    expect(document.body).toHaveTextContent(`${refused} more are refused on purpose`);
  });

  it('counts the tools outside the matrix and links each workspace that has them', () => {
    render(<MatrixPage />);
    const tools = allTools();
    expect(tools.length).toBeLessThan(WORKSPACES.flatMap((ws) => ws.tools).length);
    expect(document.body).toHaveTextContent(`${tools.length} more tools work on files`);
    expect(document.body).toHaveTextContent(
      'with Read text (OCR) listed in both PDF and Images and counted once',
    );
    for (const ws of WORKSPACES.filter((w) => w.tools.length > 0)) {
      const link = screen.getByRole('link', { name: `${ws.tools.length} in ${ws.name}` });
      // The build adds the trailing slash; tests run without it.
      expect(link.getAttribute('href')?.replace(/\/$/, '')).toBe(`/w/${ws.id}`);
    }
  });
});
