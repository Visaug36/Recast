import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handOff } from '@/lib/images/handoff';
import ImagesToPdf from './ImagesToPdf';

const makePdf = vi.fn();
const downloadResult = vi.fn();

vi.mock('@/lib/jobs/runner', () => ({
  makePdf: (...args: unknown[]) => makePdf(...args),
}));
vi.mock('@/lib/files/download', () => ({
  downloadResult: (...args: unknown[]) => downloadResult(...args),
}));

const fixture = (name: string, type: string) =>
  new File([readFileSync(join(__dirname, '../../test/fixtures', name))], name, { type });

/** jsdom draws nothing, so every photo decodes as 400 by 300. */
class FakeImage {
  src = '';
  naturalWidth = 400;
  naturalHeight = 300;
  decode() {
    return Promise.resolve();
  }
}

beforeEach(() => {
  vi.stubGlobal('Image', FakeImage);
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:test/${n++}`);
  URL.revokeObjectURL = vi.fn();
  makePdf.mockReset();
  downloadResult.mockReset();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

function photoInput(container: HTMLElement) {
  return container.querySelector('input[type=file]:not([capture])') as HTMLInputElement;
}

async function addPhotos(container: HTMLElement, files: File[]) {
  await act(async () => {
    fireEvent.change(photoInput(container), { target: { files } });
  });
  await waitFor(() =>
    expect(screen.queryByText('Drop photos here')).not.toBeInTheDocument(),
  );
}

function pageNames() {
  return within(screen.getByRole('list', { name: 'Pages' }))
    .getAllByRole('button', { pressed: undefined })
    .map((b) => b.getAttribute('aria-label'))
    .filter((label): label is string => !!label?.startsWith('Page '));
}

describe('Images to PDF', () => {
  it('starts by asking for photos, from files or the camera', () => {
    const { container } = render(<ImagesToPdf />);
    expect(screen.getByRole('heading', { name: 'Images to PDF' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose photos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take a photo' })).toBeInTheDocument();
    const cam = container.querySelector('input[capture]') as HTMLInputElement;
    expect(cam.getAttribute('capture')).toBe('environment');
    expect(cam.accept).toBe('image/*');
    expect(photoInput(container).multiple).toBe(true);
  });

  it('makes a page of each photo and explains a file it cannot use', async () => {
    const { container } = render(<ImagesToPdf />);
    await addPhotos(container, [
      fixture('photo.jpg', 'image/jpeg'),
      fixture('sample.txt', 'text/plain'),
      fixture('transparent.png', 'image/png'),
    ]);
    expect(pageNames()).toEqual([
      expect.stringContaining('Page 1, photo.jpg'),
      expect.stringContaining('Page 2, transparent.png'),
    ]);
    expect(
      screen.getByText(/sample\.txt is not a photo Recast can make a page from/),
    ).toBeInTheDocument();
  });

  it('crops to a preset shape and turns the frame', async () => {
    const { container } = render(<ImagesToPdf />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    expect(screen.getByText('400 × 300 px')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Square' }));
    expect(screen.getByText('300 × 300 px')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Free' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
    expect(screen.getByText('300 × 400 px')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByText('400 × 300 px')).toBeInTheDocument();
  });

  it('moves the crop with the keyboard', async () => {
    const { container } = render(<ImagesToPdf />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    fireEvent.click(screen.getByRole('button', { name: 'Square' }));
    const crop = screen.getByRole('group', { name: /Crop of photo\.jpg/ });
    const before = crop.style.left;
    fireEvent.keyDown(crop, { key: 'ArrowLeft', shiftKey: true });
    expect(crop.style.left).not.toBe(before);
  });

  it('reorders, duplicates and removes pages', async () => {
    const { container } = render(<ImagesToPdf />);
    await addPhotos(container, [
      fixture('photo.jpg', 'image/jpeg'),
      fixture('sample.webp', 'image/webp'),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Move page 1 later' }));
    expect(pageNames()[0]).toContain('sample.webp');

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate page 1' }));
    expect(pageNames()).toHaveLength(3);
    expect(pageNames()[1]).toContain('sample.webp');

    // The copy shares its photo with the original, so the photo stays loaded.
    fireEvent.click(screen.getByRole('button', { name: 'Remove page 2' }));
    expect(pageNames()).toHaveLength(2);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    // The last page of the JPEG goes, and so does the JPEG.
    fireEvent.click(screen.getByRole('button', { name: 'Remove page 2' }));
    expect(pageNames()).toHaveLength(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/0');
  });

  it('makes the PDF from the pages in order, with the settings chosen', async () => {
    makePdf.mockResolvedValue({
      result: {
        files: [
          { blob: new Blob(['a']), filename: 'photo.pdf' },
          { blob: new Blob(['b']), filename: 'sample.pdf' },
        ],
        warnings: [],
      },
    });
    const { container } = render(<ImagesToPdf />);
    await addPhotos(container, [
      fixture('photo.jpg', 'image/jpeg'),
      fixture('sample.webp', 'image/webp'),
    ]);
    fireEvent.click(screen.getByRole('radio', { name: 'Letter' }));
    fireEvent.click(screen.getByRole('radio', { name: 'One per image' }));
    expect(screen.getByText(/2 pages, as 2 PDFs in a ZIP/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make PDF' }));
    });

    const [pages, settings] = makePdf.mock.calls[0]!;
    expect(pages.map((p: { kind: string }) => p.kind)).toEqual(['jpg', 'webp']);
    expect(settings).toMatchObject({ size: 'letter', output: 'separate', margin: 10 });

    fireEvent.click(await screen.findByRole('button', { name: 'Download all as ZIP' }));
    expect(downloadResult).toHaveBeenCalledWith(expect.any(Array), 'recast-pages.zip');
    expect(localStorage.getItem('recast:recent')).toContain('/w/images/to-pdf/');
  });

  it('says plainly when the PDF could not be made', async () => {
    makePdf.mockResolvedValue({ error: 'Recast could not open photo.jpg.' });
    const { container } = render(<ImagesToPdf />);
    await addPhotos(container, [fixture('photo.jpg', 'image/jpeg')]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make PDF' }));
    });
    expect(
      await screen.findByText('Recast could not open photo.jpg.'),
    ).toBeInTheDocument();
  });

  it('picks up photos dropped on the home page', async () => {
    handOff([fixture('photo.jpg', 'image/jpeg')]);
    render(<ImagesToPdf />);
    expect(
      await screen.findByRole('button', { name: /Page 1, photo\.jpg/ }),
    ).toBeInTheDocument();
  });
});
