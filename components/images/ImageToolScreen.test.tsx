import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageEditRequest, ImageEditResult } from '@/lib/images/tools';
import { NO_EDIT } from '@/lib/images/types';
import { lost } from '@/lib/registry/shared';
import ImageToolScreen, { DEFAULTS, requestFor, resizeOf } from './ImageToolScreen';

const editImage = vi.fn();
const downloadBlob = vi.fn();
const zipFiles = vi.fn();

vi.mock('@/lib/jobs/runner', () => ({
  editImage: (...args: unknown[]) => editImage(...args),
}));
vi.mock('@/lib/files/download', () => ({
  downloadBlob: (...args: unknown[]) => downloadBlob(...args),
  zipFiles: (...args: unknown[]) => zipFiles(...args),
}));

const fixture = (name: string, type: string) =>
  new File([readFileSync(join(__dirname, '../../test/fixtures', name))], name, { type });

/** jsdom draws nothing, so every picture decodes as 400 by 300. */
class FakeImage {
  src = '';
  naturalWidth = 400;
  naturalHeight = 300;
  decode() {
    return Promise.resolve();
  }
}

function done(request: ImageEditRequest, extra: Partial<ImageEditResult> = {}) {
  const stem = request.file.name.replace(/\.[^.]+$/, '');
  return {
    result: {
      blob: new Blob(['out']),
      filename: `${stem}.out`,
      kind: 'jpg',
      width: 200,
      height: 150,
      before: 1000,
      after: 400,
      untouched: false,
      warnings: [],
      ...extra,
    } satisfies ImageEditResult,
  };
}

// jsdom cannot write any picture, so it stands in for Safari, which cannot write WebP.
beforeAll(() => {
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
});

beforeEach(() => {
  vi.stubGlobal('Image', FakeImage);
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:test/${n++}`);
  URL.revokeObjectURL = vi.fn();
  editImage
    .mockReset()
    .mockImplementation((r: ImageEditRequest) => Promise.resolve(done(r)));
  downloadBlob.mockReset();
  zipFiles.mockReset().mockResolvedValue(new Blob(['zip']));
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

async function open(slug: Parameters<typeof ImageToolScreen>[0]['slug'], files: File[]) {
  const view = render(<ImageToolScreen slug={slug} />);
  const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
  return view;
}

const photo = () => fixture('photo.jpg', 'image/jpeg');
const png = () => fixture('transparent.png', 'image/png');
const requests = () => editImage.mock.calls.map((c) => c[0] as ImageEditRequest);

describe('the image tool screen', () => {
  it('starts by asking for pictures, many at once', () => {
    const { container } = render(<ImageToolScreen slug="convert" />);
    expect(screen.getByRole('heading', { name: 'Convert images' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose pictures' })).toBeInTheDocument();
    expect(
      (container.querySelector('input[type=file]') as HTMLInputElement).multiple,
    ).toBe(true);
  });

  it('does not offer WebP where the browser cannot write it', async () => {
    await open('convert', [photo()]);
    expect(screen.getByRole('radio', { name: 'JPEG' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'WebP' })).not.toBeInTheDocument();
    expect(screen.getByText(/This browser cannot write WebP/)).toBeInTheDocument();
  });

  it('explains a file it cannot use and keeps the ones it can', async () => {
    await open('convert', [
      photo(),
      fixture('sample.txt', 'text/plain'),
      fixture('empty.txt', ''),
    ]);
    expect(
      await screen.findByText(/sample\.txt is not a picture these tools can open/),
    ).toBeInTheDocument();
    expect(screen.getByText('empty.txt is empty.')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Pictures in this batch' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText('photo.jpg')).toBeInTheDocument();
  });

  it('converts every picture, one at a time, and offers them all as one ZIP', async () => {
    await open('convert', [photo(), png()]);
    fireEvent.click(screen.getByRole('radio', { name: 'PNG' }));
    fireEvent.click(screen.getByRole('button', { name: 'Convert 2 pictures' }));
    await screen.findByText('2 pictures are ready.');
    expect(requests().map((r) => [r.file.name, r.target])).toEqual([
      ['photo.jpg', 'png'],
      ['transparent.png', 'png'],
    ]);
    expect(screen.getByText(/2 KB before|before,/)).toBeInTheDocument();
    expect(screen.getByText(/60% smaller\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download all as ZIP' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalled());
    expect(zipFiles.mock.calls[0]![0]).toHaveLength(2);
    expect(downloadBlob.mock.calls[0]![1]).toBe('recast-convert.zip');
  });

  it('lets one failed picture be tried again, or taken out', async () => {
    editImage
      .mockImplementationOnce((r: ImageEditRequest) => Promise.resolve(done(r)))
      .mockResolvedValueOnce({ error: 'Recast could not finish transparent.png.' });
    await open('compress', [photo(), png()]);
    fireEvent.click(screen.getByRole('button', { name: 'Compress 2 pictures' }));
    expect(
      await screen.findByText('Recast could not finish transparent.png.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 picture did not work/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try transparent.png again' }));
    await waitFor(() => expect(editImage).toHaveBeenCalledTimes(3));
    await screen.findByText('2 pictures are ready.');

    fireEvent.click(screen.getByRole('button', { name: 'Remove transparent.png' }));
    expect(screen.queryByText('transparent.png')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('downloads a single result by itself, without a ZIP', async () => {
    await open('rotate', [photo()]);
    fireEvent.click(screen.getByRole('button', { name: 'Rotate 1 picture' }));
    await screen.findByText('photo.out is ready.');
    fireEvent.click(screen.getByRole('button', { name: 'Download photo.out' }));
    expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), 'photo.out');
    expect(zipFiles).not.toHaveBeenCalled();
  });

  it('sends a picture back to ready when the settings change', async () => {
    await open('rotate', [photo()]);
    fireEvent.click(screen.getByRole('button', { name: 'Rotate 1 picture' }));
    await screen.findByText('photo.out is ready.');
    expect(screen.getByRole('button', { name: 'All done' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
    expect(screen.getByRole('button', { name: 'Rotate 1 picture' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate 1 picture' }));
    await screen.findByText('photo.out is ready.');
    expect(requests().at(-1)!.edit).toMatchObject({ turns: 3 });
  });

  it('holds back a resize until the sizes make sense', async () => {
    await open('resize', [photo()]);
    fireEvent.click(screen.getByRole('radio', { name: 'Exact size' }));
    expect(
      screen.getByText('An exact size needs both a width and a height.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resize 1 picture' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Width in pixels'), {
      target: { value: '800' },
    });
    fireEvent.change(screen.getByLabelText('Height in pixels'), {
      target: { value: '600px' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Resize 1 picture' }));
    await screen.findByText('photo.out is ready.');
    expect(requests()[0]).toMatchObject({
      target: 'same',
      resize: { mode: 'exact', width: 800, height: 600 },
      noEnlarge: true,
    });
  });

  it('starts each crop centred on its own picture, and lets one be moved', async () => {
    await open('crop', [photo()]);
    fireEvent.click(screen.getByRole('button', { name: 'Adjust the crop of photo.jpg' }));
    expect(screen.getByText('Crop of photo.jpg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crop 1 picture' }));
    await screen.findByText('photo.out is ready.');
    // A square on a 400 by 300 picture: three quarters of its width, in the middle.
    const crop = requests()[0]!.edit!.crop;
    expect(crop.w).toBeCloseTo(0.75);
    expect(crop.h).toBeCloseTo(1);
    expect(crop.x).toBeCloseTo(0.125);
  });

  it('shows what each picture said about itself', async () => {
    editImage.mockImplementation((r: ImageEditRequest) =>
      Promise.resolve(done(r, { warnings: [lost('photo.jpg is animated.')] })),
    );
    await open('convert', [photo()]);
    fireEvent.click(screen.getByRole('button', { name: 'Convert 1 picture' }));
    expect(await screen.findByText(/photo\.jpg is animated\./)).toBeInTheDocument();
  });
});

describe('what each tool asks the worker for', () => {
  const item = {
    file: new File(['x'], 'a.png'),
    kind: 'png' as const,
    crop: { x: 0, y: 0, w: 1, h: 1 },
  };

  it('compress keeps the kind, shrinks to a long side when asked, and never grows a file', () => {
    expect(
      requestFor('compress', { ...DEFAULTS, quality: 60, longSide: 2048 }, item),
    ).toMatchObject({
      target: 'same',
      quality: 0.6,
      resize: { mode: 'fit', width: 2048, height: 2048 },
      keepSmaller: true,
    });
    expect(requestFor('compress', DEFAULTS, item)).toMatchObject({ resize: undefined });
  });

  it('rotate and crop keep the kind at a high quality', () => {
    expect(
      requestFor('rotate', { ...DEFAULTS, turns: 2, flipH: true }, item),
    ).toMatchObject({
      target: 'same',
      quality: 0.92,
      edit: { ...NO_EDIT, turns: 2, flipH: true },
    });
    expect(requestFor('crop', DEFAULTS, item)).toMatchObject({
      edit: { crop: item.crop },
    });
  });

  it('reads the resize sizes as people type them', () => {
    expect(resizeOf({ ...DEFAULTS, resizeMode: 'percent', percent: 25 })).toEqual({
      mode: 'percent',
      percent: 25,
    });
    expect(
      resizeOf({ ...DEFAULTS, resizeMode: 'fit', width: '1200', height: '' }),
    ).toEqual({
      mode: 'fit',
      width: 1200,
      height: undefined,
    });
    expect(resizeOf({ ...DEFAULTS, resizeMode: 'fit' })).toBe(
      'Type a width, a height, or both.',
    );
    expect(resizeOf({ ...DEFAULTS, resizeMode: 'fit', width: 'big' })).toBe(
      'Sizes are pixels, from 1 to 32767.',
    );
    expect(resizeOf({ ...DEFAULTS, resizeMode: 'fit', width: '40000' })).toBe(
      'Sizes are pixels, from 1 to 32767.',
    );
    expect(
      resizeOf({ ...DEFAULTS, resizeMode: 'fit', width: '20000', height: '' }),
    ).toEqual({ mode: 'fit', width: 20000, height: undefined });
  });
});
