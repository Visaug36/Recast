import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OcrResult } from '@/lib/ocr/types';
import type { Progress } from '@/lib/registry/types';
import { handOff } from '@/lib/handoff';
import ReadText, { describe as describeProgress } from './ReadText';

const readText = vi.fn();
const downloadResult = vi.fn();
const downloadBlob = vi.fn();

vi.mock('@/lib/jobs/runner', () => ({
  readText: (...args: unknown[]) => readText(...args),
}));
vi.mock('@/lib/files/download', () => ({
  downloadResult: (...args: unknown[]) => downloadResult(...args),
  downloadBlob: (...args: unknown[]) => downloadBlob(...args),
}));

const fixture = (name: string, type: string) =>
  new File([readFileSync(join(__dirname, '../../test/fixtures', name))], name, { type });

function result(over: Partial<OcrResult> = {}): OcrResult {
  return {
    files: [
      {
        blob: new Blob(['The quick brown fox']),
        filename: 'photo-text.txt',
        format: 'txt',
      },
    ],
    warnings: [],
    text: 'The quick brown fox',
    confidence: 91,
    pages: [{ file: 0, page: 1, confidence: 91, words: 4 }],
    ...over,
  } as OcrResult;
}

beforeEach(() => {
  readText.mockReset();
  downloadResult.mockReset();
  downloadBlob.mockReset();
  localStorage.clear();
});

async function add(container: HTMLElement, files: File[]) {
  const input = container.querySelector('input[type=file]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
}

describe('Read text (OCR)', () => {
  it('opens with a photo handed to it from the open page', async () => {
    handOff([fixture('photo.jpg', 'image/jpeg')]);
    render(<ReadText />);
    expect(await screen.findByText('photo.jpg')).toBeInTheDocument();
  });

  it('asks for photos or PDFs and says the reader is fetched once', () => {
    const { container } = render(<ReadText />);
    expect(screen.getByRole('heading', { name: 'Read text (OCR)' })).toBeInTheDocument();
    expect(screen.getByText(/never uploaded/)).toBeInTheDocument();
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    expect(input.accept).toContain('application/pdf');
  });

  it('refuses a file that is neither a picture nor a PDF, by its bytes', async () => {
    const { container } = render(<ReadText />);
    await add(container, [
      new File(['%PDF-'.replace('%PDF-', 'hello')], 'notes.pdf', {
        type: 'application/pdf',
      }),
    ]);
    await waitFor(() =>
      expect(screen.getByText(/notes\.pdf is not a photo or a PDF/)).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('button', { name: 'Read the text' }),
    ).not.toBeInTheDocument();
  });

  it('reads a photo into text that can be edited, copied and downloaded', async () => {
    let report: ((p: Progress) => void) | undefined;
    let finish: ((v: { result: OcrResult }) => void) | undefined;
    readText.mockImplementation(
      (_request, onProgress) =>
        new Promise((resolve) => {
          report = onProgress;
          finish = resolve;
        }),
    );
    const { container } = render(<ReadText />);
    await add(container, [fixture('photo.jpg', 'image/jpeg')]);
    await waitFor(() => expect(screen.getByText('photo.jpg')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Read the text' }));
    expect(readText.mock.calls[0]![0].output).toBe('txt');
    expect(readText.mock.calls[0]![0].files).toHaveLength(1);

    act(() => report!({ phase: 'preparing', done: 1024 * 1024, total: 3 * 1024 * 1024 }));
    expect(screen.getByText(/1\.0 of 3\.0 MB/)).toBeInTheDocument();
    act(() =>
      report!({ phase: 'reading', unit: 'page', done: 1, total: 1, percent: 42 }),
    );
    expect(screen.getByText('Reading page, 42%…')).toBeInTheDocument();

    await act(async () => finish!({ result: result() }));
    expect(screen.getByText('photo-text.txt is ready.')).toBeInTheDocument();
    expect(screen.getByText('91%')).toBeInTheDocument();
    const box = screen.getByLabelText(
      'The text, to check and edit',
    ) as HTMLTextAreaElement;
    expect(box.value).toBe('The quick brown fox');

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(downloadResult).toHaveBeenCalledWith(result().files, 'photo-text.txt');

    fireEvent.change(box, { target: { value: 'The quick red fox' } });
    fireEvent.click(screen.getByRole('button', { name: 'Download with your edits' }));
    const [blob, name] = downloadBlob.mock.calls[0]!;
    expect(name).toBe('photo-text.txt');
    expect(await (blob as Blob).text()).toBe('The quick red fox');
  });

  it('warns when the reader was unsure, and shows each page', async () => {
    readText.mockResolvedValue({
      result: result({
        confidence: 52,
        warnings: [
          {
            severity: 'changed',
            message:
              'The reader was unsure of the text on scan.pdf, so some words may be wrong. Check them against the original.',
          },
        ],
        pages: [
          { file: 0, page: 1, confidence: 48, words: 30 },
          { file: 0, page: 2, confidence: 0, words: 0, kept: true },
        ],
      }),
    });
    const { container } = render(<ReadText />);
    await add(container, [fixture('sample.pdf', 'application/pdf')]);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Read the text' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Searchable PDF' }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the text' }));
    await waitFor(() => expect(screen.getByText('52%')).toBeInTheDocument());
    expect(readText.mock.calls[0]![0].output).toBe('pdf');
    expect(screen.getByText(/Low confidence/)).toBeInTheDocument();
    expect(screen.getByText(/The reader was unsure/)).toBeInTheDocument();
    expect(screen.getByLabelText('The text that was read')).toHaveAttribute('readonly');
    expect(screen.getByText('kept')).toBeInTheDocument();
  });

  it('says plainly when the text could not be read', async () => {
    readText.mockResolvedValue({
      error: 'The text reader did not load. Reload the page and try again.',
    });
    const { container } = render(<ReadText />);
    await add(container, [fixture('photo.jpg', 'image/jpeg')]);
    await waitFor(() => screen.getByRole('button', { name: 'Read the text' }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the text' }));
    await waitFor(() =>
      expect(screen.getByText(/did not load\. Reload the page/)).toBeInTheDocument(),
    );
  });
});

describe('describing progress', () => {
  it('names the page when there are several', () => {
    expect(describeProgress({ phase: 'reading', unit: 'page', done: 2, total: 5 })).toBe(
      'Reading page 2 of 5…',
    );
    expect(describeProgress({ phase: 'writing' })).toBe('Writing the file…');
    expect(describeProgress(undefined)).toBe('Getting the English reader ready…');
  });
});
