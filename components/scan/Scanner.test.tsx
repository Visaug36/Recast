import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INSET_QUAD, type Quad } from '@/lib/scan/types';
import Scanner from './Scanner';

const detectScan = vi.fn();
const previewScan = vi.fn();
const makeScanPdf = vi.fn();
const downloadResult = vi.fn();

vi.mock('@/lib/jobs/runner', () => ({
  detectScan: (...args: unknown[]) => detectScan(...args),
  previewScan: (...args: unknown[]) => previewScan(...args),
  makeScanPdf: (...args: unknown[]) => makeScanPdf(...args),
}));
vi.mock('@/lib/files/download', () => ({
  downloadResult: (...args: unknown[]) => downloadResult(...args),
}));

const fixture = (name: string, type: string) =>
  new File([readFileSync(join(__dirname, '../../test/fixtures', name))], name, { type });

const FOUND: Quad = [
  { x: 0.2, y: 0.1 },
  { x: 0.8, y: 0.12 },
  { x: 0.85, y: 0.9 },
  { x: 0.15, y: 0.88 },
];

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:test/${n++}`);
  URL.revokeObjectURL = vi.fn();
  detectScan.mockReset();
  previewScan.mockReset();
  makeScanPdf.mockReset();
  downloadResult.mockReset();
  // The first photo has a page in it; any later one does not.
  detectScan.mockImplementation(async (file: File) => ({
    detection: {
      quad: file.name === 'photo.jpg' ? FOUND : undefined,
      working: new Blob(['w'], { type: 'image/jpeg' }),
      width: 1200,
      height: 1600,
    },
  }));
  previewScan.mockResolvedValue({ preview: new Blob(['p'], { type: 'image/jpeg' }) });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

function photoInput(container: HTMLElement) {
  return container.querySelector('input[type=file]:not([capture])') as HTMLInputElement;
}

async function addPhotos(container: HTMLElement, files: File[]) {
  await act(async () => {
    fireEvent.change(photoInput(container), { target: { files } });
  });
  await waitFor(() =>
    expect(screen.queryByText('Finding the page…')).not.toBeInTheDocument(),
  );
}

const corner = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name} corner of the page`) });

describe('Scan to PDF', () => {
  it('starts by asking to photograph a page, with the back camera', () => {
    const { container } = render(<Scanner />);
    expect(screen.getByRole('heading', { name: 'Scan to PDF' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scan a page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose photos' })).toBeInTheDocument();
    const cam = container.querySelector('input[capture]') as HTMLInputElement;
    expect(cam.getAttribute('capture')).toBe('environment');
    expect(photoInput(container).multiple).toBe(true);
  });

  it('places the corners it found, and says when it found none', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [
      fixture('photo.jpg', 'image/jpeg'),
      fixture('transparent.png', 'image/png'),
      fixture('sample.txt', 'text/plain'),
    ]);

    expect(detectScan).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText(/sample\.txt is not a photo Recast can scan/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/could not find the edges of the page in transparent\.png/),
    ).toBeInTheDocument();

    // The newest page is the one on screen, at the inset corners.
    expect(corner('Top left').style.left).toBe(`${INSET_QUAD[0].x * 100}%`);
    expect(screen.getByRole('button', { name: 'Reset the corners' })).toBeInTheDocument();

    // The first page sits at the corners detection found.
    fireEvent.click(screen.getByRole('button', { name: /^Page 1, photo\.jpg/ }));
    expect(corner('Top left').style.left).toBe('20%');
    expect(corner('Bottom right').style.top).toBe('90%');
    expect(
      screen.getByRole('button', { name: 'Back to the found edges' }),
    ).toBeInTheDocument();
  });

  it('moves a corner with the keyboard and redraws the preview once it settles', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    await waitFor(() => expect(previewScan).toHaveBeenCalledTimes(1));
    expect(previewScan.mock.calls[0]![1]).toEqual(FOUND);
    expect(previewScan.mock.calls[0]![2]).toBe('document');
    expect(
      await screen.findByRole('img', { name: /photo\.jpg, flattened/ }),
    ).toBeInTheDocument();

    const topLeft = corner('Top left');
    fireEvent.keyDown(topLeft, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(topLeft, { key: 'ArrowDown' });
    expect(parseFloat(topLeft.style.left)).toBeCloseTo(25);
    expect(parseFloat(topLeft.style.top)).toBeCloseTo(10.5);

    // Two moves in quick succession make one new preview, not two.
    await waitFor(() => expect(previewScan).toHaveBeenCalledTimes(2));
    const [, quad] = previewScan.mock.calls[1]!;
    expect((quad as Quad)[0].x).toBeCloseTo(0.25);
    expect((quad as Quad)[0].y).toBeCloseTo(0.105);
  });

  it('refuses to fold the page over itself', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    const topLeft = corner('Top left');
    for (let i = 0; i < 40; i += 1)
      fireEvent.keyDown(topLeft, { key: 'ArrowRight', shiftKey: true });
    // It stops short of the top right corner instead of crossing it.
    expect(parseFloat(topLeft.style.left)).toBeLessThan(80);
  });

  it('changes the look, and can give every page the same one', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [
      fixture('photo.jpg', 'image/jpeg'),
      fixture('sample.webp', 'image/webp'),
    ]);
    const look = screen.getByRole('radiogroup', { name: 'Look' });
    fireEvent.click(within(look).getByRole('radio', { name: 'Enhance' }));
    expect(screen.getByText(/colors kept/)).toBeInTheDocument();
    await waitFor(() =>
      expect(previewScan.mock.calls.some((call) => call[2] === 'enhance')).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Use this look on every page' }));
    makeScanPdf.mockResolvedValue({
      result: { files: [{ blob: new Blob(['%PDF']), filename: 'scan-2026-12-11.pdf' }] },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make PDF' }));
    });
    const [requests] = makeScanPdf.mock.calls[0]!;
    expect((requests as { filter: string }[]).map((r) => r.filter)).toEqual([
      'enhance',
      'enhance',
    ]);
  });

  it('makes one PDF from every page, in order, with the settings', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [
      fixture('photo.jpg', 'image/jpeg'),
      fixture('transparent.png', 'image/png'),
    ]);

    // Page 2 to the front, with Alt and an arrow key.
    fireEvent.keyDown(screen.getByRole('button', { name: /^Page 2, transparent\.png/ }), {
      key: 'ArrowLeft',
      altKey: true,
    });
    const size = screen.getByRole('radiogroup', { name: 'Page size' });
    fireEvent.click(within(size).getByRole('radio', { name: 'Letter' }));
    const margins = screen.getByRole('radiogroup', { name: 'Margins' });
    fireEvent.click(within(margins).getByRole('radio', { name: 'Small' }));
    expect(screen.getByText('2 pages, in one PDF.')).toBeInTheDocument();

    makeScanPdf.mockResolvedValue({
      result: {
        files: [{ blob: new Blob(['%PDF']), filename: 'scan-2026-12-11.pdf' }],
        warnings: [],
      },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make PDF' }));
    });

    const [requests, settings] = makeScanPdf.mock.calls[0]!;
    expect((requests as { file: File }[]).map((r) => r.file.name)).toEqual([
      'transparent.png',
      'photo.jpg',
    ]);
    expect((requests as { quad: Quad }[])[1]!.quad).toEqual(FOUND);
    expect(settings).toEqual({ size: 'letter', margin: 5 });
    expect(screen.getByText('scan-2026-12-11.pdf is ready.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(downloadResult).toHaveBeenCalledWith(
      [expect.objectContaining({ filename: 'scan-2026-12-11.pdf' })],
      'recast-scan.zip',
    );
    expect(JSON.parse(localStorage.getItem('recast:recent') ?? '[]')).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'scan-to-pdf' })]),
    );
  });

  it('says what went wrong when the PDF cannot be made', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    makeScanPdf.mockResolvedValue({ error: 'Recast could not make the PDF.' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make PDF' }));
    });
    expect(screen.getByText('Recast could not make the PDF.')).toBeInTheDocument();
  });

  it('removes a page and lets go of its pictures', async () => {
    const { container } = render(<Scanner />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    await screen.findByRole('img', { name: /flattened/ });
    fireEvent.click(screen.getByRole('button', { name: 'Remove page 1' }));
    expect(screen.getByRole('button', { name: 'Scan a page' })).toBeInTheDocument();
    // The working copy and its preview.
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/0');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/1');
  });
});
