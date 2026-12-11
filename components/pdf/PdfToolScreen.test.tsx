import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PdfInfo, PdfToolRequest } from '@/lib/pdf/types';
import { handOff } from '@/lib/handoff';
import PdfToolScreen from './PdfToolScreen';

const runPdfTool = vi.fn();
const inspectPdf = vi.fn();
const pdfThumbnails = vi.fn();

vi.mock('@/lib/jobs/runner', () => ({
  runPdfTool: (...args: unknown[]) => runPdfTool(...args),
  inspectPdf: (...args: unknown[]) => inspectPdf(...args),
  pdfThumbnails: (...args: unknown[]) => pdfThumbnails(...args),
}));
vi.mock('@/lib/files/download', () => ({ downloadResult: vi.fn() }));

const pdf = (name: string) =>
  new File(['%PDF-1.7\n%fake\n'], name, { type: 'application/pdf' });

function info(pages = 3, extra: Partial<PdfInfo> = {}): PdfInfo {
  return {
    pages: Array.from({ length: pages }, () => ({
      width: 612,
      height: 792,
      rotation: 0,
    })),
    encrypted: false,
    fields: [],
    xfa: false,
    metadata: {
      title: 'Plan',
      author: 'Someone',
      subject: '',
      keywords: '',
      creator: '',
      producer: '',
      created: '',
      modified: '',
    },
    ...extra,
  };
}

beforeEach(() => {
  runPdfTool.mockReset().mockResolvedValue({
    result: { files: [{ filename: 'out.pdf', blob: new Blob(['x']) }], warnings: [] },
  });
  inspectPdf.mockReset().mockResolvedValue({ info: info() });
  pdfThumbnails
    .mockReset()
    .mockImplementation((_f: File, _w: number, pages?: number[]) =>
      Promise.resolve({ thumbs: (pages ?? [0, 1, 2]).map(() => new Blob(['j'])) }),
    );
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:test/${n++}`);
  URL.revokeObjectURL = vi.fn();
  localStorage.clear();
});

async function open(slug: string, files: File[]) {
  const view = render(<PdfToolScreen slug={slug} />);
  const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
  return view;
}

const lastRequest = () => runPdfTool.mock.calls.at(-1)?.[0] as PdfToolRequest;

describe('the PDF tool screen', () => {
  it('opens with the PDFs handed to it from the open page', async () => {
    handOff([pdf('shared-a.pdf'), pdf('shared-b.pdf')]);
    render(<PdfToolScreen slug="merge" />);
    expect(
      await screen.findByRole('button', { name: 'Merge 2 PDFs' }),
    ).toBeInTheDocument();
  });

  it('refuses a file that is not a PDF, whatever it is called', async () => {
    await open('compress', [new File(['hello'], 'notes.pdf')]);
    expect(await screen.findByText(/notes\.pdf is not a PDF/)).toBeInTheDocument();
    expect(runPdfTool).not.toHaveBeenCalled();
  });

  it('sends a locked PDF to Unlock instead of failing later', async () => {
    inspectPdf.mockResolvedValue({ info: info(0, { encrypted: true }) });
    await open('stamp', [pdf('locked.pdf')]);
    const link = await screen.findByRole('link', { name: 'unlock it first' });
    expect(link).toHaveAttribute('href', expect.stringMatching(/^\/w\/pdf\/unlock\/?$/));
  });

  it('merges in the order the list shows', async () => {
    await open('merge', [pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Move c.pdf up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge 3 PDFs' }));
    const request = lastRequest();
    expect(request.tool).toBe('merge');
    if (request.tool === 'merge')
      expect(request.files.map((f) => f.name)).toEqual(['a.pdf', 'c.pdf', 'b.pdf']);
  });

  it('counts the files a split makes before it runs', async () => {
    await open('split', [pdf('long.pdf')]);
    fireEvent.change(await screen.findByLabelText('Ranges'), {
      target: { value: '1-2, 3' },
    });
    expect(screen.getByText('3 pages into 2 PDFs, in a ZIP.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Split PDF' }));
    expect(lastRequest()).toMatchObject({
      tool: 'split',
      mode: { kind: 'ranges', ranges: '1-2, 3' },
    });
  });

  it('will not add a password until both copies match', async () => {
    await open('protect', [pdf('secret.pdf')]);
    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'hunter22' },
    });
    fireEvent.change(screen.getByLabelText('The password again'), {
      target: { value: 'hunter2' },
    });
    const go = screen.getByRole('button', { name: 'Add password' });
    expect(go).toBeDisabled();
    expect(screen.getByText('The two passwords are not the same.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('The password again'), {
      target: { value: 'hunter22' },
    });
    fireEvent.click(go);
    expect(lastRequest()).toMatchObject({
      tool: 'protect',
      password: 'hunter22',
      allow: { print: true, copy: true, edit: false },
    });
  });

  it('redacts a box added and moved with the keyboard alone', async () => {
    await open('redact', [pdf('statement.pdf')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a black box' }));
    const box = screen.getByRole('button', { name: /^black box 1:/ });
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Redact 1 area on 1 page' }));
    const request = lastRequest();
    expect(request.tool).toBe('redact');
    if (request.tool === 'redact') {
      expect(request.boxes).toHaveLength(1);
      expect(request.boxes[0]!.page).toBe(0);
      expect(request.boxes[0]!.x).toBeCloseTo(0.31);
    }
  });

  it('organizes: a removed page and a turned page reach the plan', async () => {
    await open('organize', [pdf('deck.pdf')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove page 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn page 1 right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save PDF' }));
    expect(lastRequest()).toMatchObject({
      tool: 'organize',
      plan: [
        { kind: 'page', page: 0, rotate: 90 },
        { kind: 'page', page: 2, rotate: 0 },
      ],
    });
  });

  it('extracts only the selected pages', async () => {
    await open('organize', [pdf('deck.pdf')]);
    const grid = await screen.findByRole('list', { name: 'Pages' });
    fireEvent.click(within(grid).getByRole('button', { name: /^Page 3,/ }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Extract 1 selected page as a new PDF' }),
    );
    expect(lastRequest()).toMatchObject({ plan: [{ kind: 'page', page: 2 }] });
  });

  it('shows the size before and after compressing', async () => {
    runPdfTool.mockResolvedValue({
      result: {
        files: [{ filename: 'big-compressed.pdf', blob: new Blob(['x']) }],
        warnings: [],
        sizes: { before: 4 * 1024 * 1024, after: 1024 * 1024 },
      },
    });
    await open('compress', [pdf('big.pdf')]);
    fireEvent.click(await screen.findByRole('button', { name: /^Compress/ }));
    await waitFor(() =>
      expect(
        screen.getByText('4.0 MB before, 1.0 MB after: 75% smaller.'),
      ).toBeInTheDocument(),
    );
  });

  it('shows a failure in words, never a stack', async () => {
    runPdfTool.mockResolvedValue({ error: 'That password is not right.' });
    inspectPdf.mockResolvedValue({ info: info(0, { encrypted: true }) });
    await open('unlock', [pdf('locked.pdf')]);
    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'nope' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove password' }));
    expect(await screen.findByText('That password is not right.')).toBeInTheDocument();
  });

  it('compares two PDFs and lists the changed lines', async () => {
    runPdfTool.mockResolvedValue({
      result: {
        files: [],
        warnings: [],
        compare: {
          removed: 1,
          added: 1,
          linesA: 2,
          linesB: 2,
          chunks: [
            { kind: 'same', lines: [{ text: 'Hello', page: 0 }] },
            { kind: 'removed', lines: [{ text: 'old line', page: 0 }] },
            { kind: 'added', lines: [{ text: 'new line', page: 0 }] },
          ],
        },
      },
    });
    await open('compare', [pdf('one.pdf'), pdf('two.pdf')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare the text' }));
    expect(lastRequest()).toMatchObject({ tool: 'compare' });
    expect(
      await screen.findByText('1 line only in one.pdf, 1 line only in two.pdf.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Only in one\.pdf, page 1/)).toBeInTheDocument();
  });
});
