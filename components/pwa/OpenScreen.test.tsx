import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeHandOff } from '@/lib/handoff';
import { fixture } from '@/test/fixtures';
import OpenScreen from './OpenScreen';

const push = vi.fn();
let query = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => query,
}));

let consumer: ((params: unknown) => void) | undefined;

beforeEach(() => {
  push.mockReset();
  query = new URLSearchParams();
  takeHandOff();
  (window as { launchQueue?: unknown }).launchQueue = {
    setConsumer: (fn: (params: unknown) => void) => {
      consumer = fn;
    },
  };
});
afterEach(() => {
  delete (window as { launchQueue?: unknown }).launchQueue;
  vi.unstubAllGlobals();
});

async function launch(files: File[]) {
  await act(async () => {
    consumer!({ files: files.map((file) => ({ getFile: async () => file })) });
  });
}

describe('the open page', () => {
  it('lists PDFs opened with Recast and hands them to the chosen tool', async () => {
    render(<OpenScreen />);
    await launch([
      fixture('sample.pdf', 'Contract.pdf'),
      fixture('sample.pdf', 'Annex.pdf'),
    ]);
    expect(
      await screen.findByRole('heading', { name: '2 files ready' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Contract.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Merge PDFs/ }));
    expect(push).toHaveBeenCalledWith('/w/pdf/merge/');
    expect(takeHandOff().map((f) => f.name)).toEqual(['Contract.pdf', 'Annex.pdf']);
  });

  it('offers the photo tools for photos, and leaves out what it cannot open', async () => {
    render(<OpenScreen />);
    await launch([
      fixture('photo.jpg'),
      new File([new Uint8Array([0x4d, 0x5a, 0, 0])], 'x.exe'),
    ]);
    expect(await screen.findByText(/1 file cannot be opened/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Just convert/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Scan to PDF/ }));
    expect(push).toHaveBeenCalledWith('/w/images/scan/');
    expect(takeHandOff().map((f) => f.name)).toEqual(['photo.jpg']);
  });

  it('splits a document and a photo between the two tools that take them', async () => {
    render(<OpenScreen />);
    await launch([fixture('sample.docx'), fixture('photo.jpg')]);
    const convert = await screen.findByRole('button', { name: /Just convert/ });
    expect(convert).toHaveTextContent('Takes 1 of the 2 files');
    expect(screen.getByRole('button', { name: /Images to PDF/ })).toHaveTextContent(
      'Takes 1 of the 2 files',
    );
    fireEvent.click(convert);
    expect(push).toHaveBeenCalledWith('/');
    expect(takeHandOff().map((f) => f.name)).toEqual(['sample.docx']);
  });

  it('keeps an odd name whole: accents, emoji and spaces', async () => {
    render(<OpenScreen />);
    const odd = new File(
      [await fixture('sample.pdf').arrayBuffer()],
      'Résumé – 2026 📄.pdf',
      {
        type: 'application/pdf',
      },
    );
    await launch([odd]);
    expect(await screen.findByText('Résumé – 2026 📄.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Merge PDFs/ }));
    expect(takeHandOff()[0]!.name).toBe('Résumé – 2026 📄.pdf');
  });

  it('says an empty file is empty, rather than sending it to a PDF tool', async () => {
    render(<OpenScreen />);
    await launch([new File([], 'empty.pdf', { type: 'application/pdf' })]);
    await waitFor(() =>
      expect(
        screen.getByText('This file is empty, so there is nothing to open.'),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByRole('list', { name: 'What to do with them' })).toBeNull();
  });

  it('takes files from the share sheet', async () => {
    query = new URLSearchParams('shared=1');
    const store = new Map<string, Response>([
      [
        'http://localhost/Recast/__shared/0',
        new Response('%PDF-1.7\n', {
          headers: { 'content-type': 'application/pdf', 'x-name': 'Shared%20scan.pdf' },
        }),
      ],
    ]);
    vi.stubGlobal('caches', {
      open: async () => ({
        keys: async () => [...store.keys()].map((u) => new Request(u)),
        match: async (r: Request) => store.get(r.url),
        delete: async (r: Request) => store.delete(r.url),
      }),
    });
    render(<OpenScreen />);
    expect(await screen.findByText('Shared scan.pdf')).toBeInTheDocument();
    expect(store.size).toBe(0);
  });

  it('says when nothing arrived, and offers to choose files', async () => {
    render(<OpenScreen />);
    expect(
      await screen.findByRole('heading', { name: 'Nothing arrived to open' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose files' })).toBeInTheDocument();
  });

  it('says plainly when none of the files can be opened', async () => {
    render(<OpenScreen />);
    await launch([new File(['MZ'], 'setup.exe')]);
    await waitFor(() =>
      expect(screen.getByText(/Recast cannot open these files/)).toBeInTheDocument(),
    );
    expect(screen.queryByRole('list', { name: 'What to do with them' })).toBeNull();
  });
});
