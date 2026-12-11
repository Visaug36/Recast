import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useJobs } from '@/lib/jobs/store';
import WorkspaceScreen from './WorkspaceScreen';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeEach(() => useJobs.getState().clear());
afterEach(() => window.history.replaceState(null, '', '/'));

describe('a workspace', () => {
  it('offers what its formats can become, from the registry', () => {
    render(<WorkspaceScreen id="word" />);
    expect(screen.getByRole('heading', { name: 'Word' })).toBeInTheDocument();
    const picker = screen.getByRole('radiogroup', { name: 'Convert to' });
    const options = within(picker)
      .getAllByRole('radio')
      .map((r) => r.textContent);
    expect(options).toContain('.pdf');
    // .rtf can become .docx, so Word to Word is a real choice here.
    expect(options).toContain('.docx');
  });

  it('switches to what can become its formats', () => {
    render(<WorkspaceScreen id="word" />);
    fireEvent.click(screen.getByRole('tab', { name: 'To Word' }));
    const picker = screen.getByRole('radiogroup', { name: 'Make Word files as' });
    expect(
      within(picker)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(['.docx', '.rtf']);
  });

  it('starts on the target a link asked for', () => {
    window.history.replaceState(null, '', '/w/data/?to=json');
    render(<WorkspaceScreen id="data" />);
    expect(
      screen.getByRole('radio', { name: '.json', checked: true }),
    ).toBeInTheDocument();
  });

  it('sends queued files to the newly chosen target when they can go there', () => {
    useJobs
      .getState()
      .addJob({ file: new File(['# a'], 'a.md'), from: 'md', to: 'html' });
    render(<WorkspaceScreen id="text" />);
    const picker = screen.getByRole('radiogroup', { name: 'Convert to' });
    fireEvent.click(within(picker).getByRole('radio', { name: '.pdf' }));
    expect(useJobs.getState().jobs[0]?.to).toBe('pdf');
  });

  it('lists the tools of a workspace that has no formats of its own', () => {
    render(<WorkspaceScreen id="images" />);
    const toPdf = screen.getByRole('link', { name: /^Images to PDF/ });
    expect(toPdf.getAttribute('href')?.replace(/\/$/, '')).toBe('/w/images/to-pdf');
    const scan = screen.getByRole('link', { name: /^Scan to PDF/ });
    expect(scan.getAttribute('href')?.replace(/\/$/, '')).toBe('/w/images/scan');
    expect(scan).toHaveTextContent('flattened and cleaned into a PDF');
  });
});
