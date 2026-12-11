import { afterEach, describe, expect, it, vi } from 'vitest';
import { IMAGES_TO_PDF, PDF_TOOLS, READ_TEXT } from '@/lib/workspaces';
import { fixture } from '@/test/fixtures';
import { JUST_CONVERT, choicesFor, kindOf, onLaunch, takeShared } from './receive';
import { SHARED_CACHE } from './constants';

describe('what to offer', () => {
  it('offers the photo tools for photos', () => {
    const tools = choicesFor(['image', 'image']).map((c) => c.tool);
    expect(tools[0]).toBe(IMAGES_TO_PDF);
    expect(tools).toContain(READ_TEXT);
    expect(tools).not.toContain(JUST_CONVERT);
  });

  it('offers converting, every PDF tool and reading text for PDFs', () => {
    const tools = choicesFor(['pdf']).map((c) => c.tool);
    expect(tools[0]).toBe(JUST_CONVERT);
    for (const tool of PDF_TOOLS) expect(tools).toContain(tool);
    expect(tools).toContain(READ_TEXT);
  });

  it('sends documents, and documents with PDFs, to Just convert', () => {
    for (const kinds of [['document'], ['document', 'pdf']] as const) {
      const choices = choicesFor(kinds);
      expect(choices.map((c) => c.tool)).toEqual([JUST_CONVERT]);
      expect(choices[0]!.takes).toEqual(['document', 'pdf']);
    }
  });

  it('splits a mix with photos between Just convert and Images to PDF', () => {
    for (const kinds of [
      ['pdf', 'image'],
      ['document', 'image', 'pdf'],
    ] as const) {
      const choices = choicesFor(kinds);
      expect(choices.map((c) => c.tool)).toEqual([JUST_CONVERT, IMAGES_TO_PDF]);
      expect(choices[0]!.takes).toEqual(['document', 'pdf']);
      expect(choices[1]!.takes).toEqual(['image']);
    }
  });

  it('offers nothing for files Recast cannot open, and ignores them in a mix', () => {
    expect(choicesFor([])).toEqual([]);
    expect(choicesFor(['unknown'])).toEqual([]);
    expect(choicesFor(['empty'])).toEqual([]);
    expect(choicesFor(['unknown', 'pdf'])[0]!.tool).toBe(JUST_CONVERT);
    expect(choicesFor(['unknown', 'image'])[0]!.tool).toBe(IMAGES_TO_PDF);
  });
});

describe('telling what arrived', () => {
  it('goes by the bytes, not the name', async () => {
    expect(await kindOf(fixture('photo.jpg'))).toBe('image');
    expect(await kindOf(fixture('sample.pdf'))).toBe('pdf');
    expect(await kindOf(fixture('sample.md'))).toBe('document');
    expect(await kindOf(fixture('sample.docx'))).toBe('document');
    expect(await kindOf(new File([], 'empty.pdf', { type: 'application/pdf' }))).toBe(
      'empty',
    );
    const lying = new File([await fixture('sample.pdf').arrayBuffer()], 'notes.txt');
    expect(await kindOf(lying)).toBe('pdf');
    expect(
      await kindOf(new File([new Uint8Array([0x4d, 0x5a, 0x90, 0])], 'setup.exe')),
    ).toBe('unknown');
  });
});

describe('receiving', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as { launchQueue?: unknown }).launchQueue;
  });

  it('takes shared files in order, under their names, and leaves none behind', async () => {
    const store = new Map<string, Response>();
    const cache = {
      keys: async () => [...store.keys()].map((url) => new Request(url)),
      match: async (r: Request) => store.get(r.url)?.clone(),
      delete: async (r: Request) => store.delete(r.url),
    };
    const open = vi.fn(async () => cache);
    vi.stubGlobal('caches', { open });
    const put = (i: number, name: string, body: string, type: string) =>
      store.set(
        `http://localhost/__shared/${i}`,
        new Response(body, {
          headers: {
            'content-type': type,
            'x-name': encodeURIComponent(name),
            'x-modified': '5',
          },
        }),
      );
    put(10, 'third.png', 'c', 'image/png');
    put(2, 'second, café.pdf', 'b', 'application/pdf');
    put(0, 'first.txt', 'a', 'text/plain');

    const files = await takeShared();
    expect(open).toHaveBeenCalledWith(SHARED_CACHE);
    expect(files.map((f) => f.name)).toEqual([
      'first.txt',
      'second, café.pdf',
      'third.png',
    ]);
    expect(files[1]!.type).toBe('application/pdf');
    expect(files[0]!.lastModified).toBe(5);
    expect(await files[2]!.text()).toBe('c');
    expect(store.size).toBe(0);
  });

  it('reads the files an app launch hands over', async () => {
    let consumer: ((p: unknown) => void) | undefined;
    (window as { launchQueue?: unknown }).launchQueue = {
      setConsumer: (fn: (p: unknown) => void) => {
        consumer = fn;
      },
    };
    const got = new Promise<File[]>((resolve) => onLaunch(resolve));
    const file = new File(['x'], 'opened.docx');
    consumer!({ files: [{ getFile: async () => file }] });
    expect((await got).map((f) => f.name)).toEqual(['opened.docx']);
  });
});
