import { SHARED_CACHE } from './constants';
import { detectImage } from '@/lib/images/detect';
import { detectFormat } from '@/lib/files/detect';
import {
  IMAGES_TO_PDF,
  IMAGE_TOOLS,
  PDF_TOOLS,
  READ_TEXT,
  SCAN_TO_PDF,
  type Tool,
} from '@/lib/workspaces';

/**
 * Files that reach Recast from outside the page: shared to it from another
 * app, or opened with it from the file manager. Both land on `/open/`, which
 * asks what to do with them.
 */

/**
 * Takes the files the share target left in this browser's cache, and deletes
 * them as it goes, so a shared file is never kept longer than it takes to
 * open the page.
 */
export async function takeShared(): Promise<File[]> {
  if (typeof caches === 'undefined') return [];
  const cache = await caches.open(SHARED_CACHE);
  const keys = [...(await cache.keys())].sort(
    (a, b) => Number(a.url.split('/').pop()) - Number(b.url.split('/').pop()),
  );
  const files: File[] = [];
  for (const key of keys) {
    const response = await cache.match(key);
    await cache.delete(key);
    if (!response) continue;
    const blob = await response.blob();
    let name = 'shared file';
    try {
      name = decodeURIComponent(response.headers.get('x-name') ?? name);
    } catch {
      // A name the share sheet garbled still opens, under a plain name.
    }
    files.push(
      new File([blob], name, {
        type: response.headers.get('content-type') ?? '',
        lastModified: Number(response.headers.get('x-modified')) || Date.now(),
      }),
    );
  }
  return files;
}

interface LaunchParams {
  files?: readonly { getFile(): Promise<File> }[];
}
interface LaunchQueue {
  setConsumer(fn: (params: LaunchParams) => void): void;
}

/** Calls `fn` with the files the app was opened with, in Chrome and Edge. */
export function onLaunch(fn: (files: File[]) => void): void {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => {
    if (!params.files || params.files.length === 0) return;
    void Promise.all(params.files.map((handle) => handle.getFile())).then(fn, () =>
      fn([]),
    );
  });
}

export type Kind = 'image' | 'pdf' | 'document' | 'empty' | 'unknown';

/** What a file is, as far as Recast's tools are concerned. */
export async function kindOf(file: File): Promise<Kind> {
  // Detection goes by the name when there are no bytes to read, and an empty
  // file named .pdf would be sent to a PDF tool only to fail there.
  if (file.size === 0) return 'empty';
  if (await detectImage(file)) return 'image';
  const detection = await detectFormat(file);
  // A ZIP is Word, Excel or PowerPoint until the converter opens it and says
  // otherwise, which it does with a message of its own.
  if (detection.needsArchiveCheck) return 'document';
  if (detection.reason || !detection.format) return 'unknown';
  return detection.format === 'pdf' ? 'pdf' : 'document';
}

/** The home page's converter, offered as a tool beside the others. */
export const JUST_CONVERT: Tool = {
  id: 'just-convert',
  name: 'Just convert',
  href: '/',
  icon: 'docx',
  blurb: 'Turn each file into another format: Word, PDF, text, spreadsheets and more.',
  keywords: '',
};

export interface Choice {
  tool: Tool;
  /** Which of the received files this tool takes. */
  takes: readonly Kind[];
}

/**
 * The tools that can take what arrived. Photos get the photo tools, PDFs the
 * PDF tools, and documents go to Just convert. A mix with photos in it is
 * offered both halves: Just convert for the documents and PDFs, Images to PDF
 * for the photos, each saying how many of the files it takes, so nothing is
 * sent somewhere the person did not pick.
 */
export function choicesFor(kinds: readonly Kind[]): Choice[] {
  const known = kinds.filter((k) => k !== 'unknown' && k !== 'empty');
  if (known.length === 0) return [];
  const only = (k: Kind) => known.every((x) => x === k);
  if (only('image'))
    return [IMAGES_TO_PDF, SCAN_TO_PDF, READ_TEXT, ...IMAGE_TOOLS].map((tool) => ({
      tool,
      takes: ['image'],
    }));
  if (only('pdf'))
    return [
      { tool: JUST_CONVERT, takes: ['pdf'] },
      ...PDF_TOOLS.map((tool) => ({ tool, takes: ['pdf'] as const })),
      { tool: READ_TEXT, takes: ['pdf'] },
    ];
  if (!known.includes('image'))
    return [{ tool: JUST_CONVERT, takes: ['document', 'pdf'] }];
  return [
    { tool: JUST_CONVERT, takes: ['document', 'pdf'] },
    { tool: IMAGES_TO_PDF, takes: ['image'] },
  ];
}
