import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { totals } from '@/lib/registry/matrix';
import { WORKSPACES } from '@/lib/workspaces';
import MatrixPage from './page';

describe('the matrix page', () => {
  it('states counts taken from the registry', () => {
    render(<MatrixPage />);
    const { formats, pairs, refused } = totals();
    expect(document.body).toHaveTextContent(`${formats} formats and ${pairs} pairs`);
    expect(document.body).toHaveTextContent(`${refused} more are refused on purpose`);
  });

  it('names every photo tool, counted from the workspaces', () => {
    render(<MatrixPage />);
    const tools = WORKSPACES.flatMap((ws) => ws.tools);
    expect(document.body).toHaveTextContent(`with ${tools.length} tools of their own`);
    for (const tool of tools) {
      const link = screen.getByRole('link', { name: tool.name });
      // The build adds the trailing slash; tests run without it.
      expect(link.getAttribute('href')?.replace(/\/$/, '')).toBe(
        tool.href.replace(/\/$/, ''),
      );
    }
  });
});
